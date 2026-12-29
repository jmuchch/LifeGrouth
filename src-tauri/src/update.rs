//! 应用自动更新：读取 GitHub Release 上的 update.json 清单，多源下载安装包并校验 SHA-256
//!
//! 清单地址（可被公共加速镜像改写）：
//!   https://github.com/jmuchch/LifeGrouth/releases/latest/download/update.json
//! 清单格式：
//! {
//!   "version": "0.2.0",
//!   "notes": ["新增 ...", "修复 ..."],
//!   "android": { "file": "LifeGrouth-0.2.0-arm64-release.apk", "sha256": "...", "size": 154540872 },
//!   "linux": { "file": "LifeGrouth_0.2.0_amd64.deb", "sha256": "...", "size": 43825924 }
//! }

use crate::download;
use crate::tts::DownloadProgress;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::Read;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

const UPDATE_MANIFEST_URL: &str =
    "https://github.com/jmuchch/LifeGrouth/releases/latest/download/update.json";
const RELEASE_DOWNLOAD_BASE: &str = "https://github.com/jmuchch/LifeGrouth/releases/download";

#[derive(Deserialize, Clone)]
struct AssetDef {
    file: String,
    sha256: String,
    size: u64,
}

#[derive(Deserialize)]
struct Manifest {
    version: String,
    #[serde(default)]
    notes: Vec<String>,
    android: Option<AssetDef>,
    windows: Option<AssetDef>,
    linux: Option<AssetDef>,
}

#[derive(Serialize, Clone)]
pub struct UpdateInfo {
    pub version: String,
    pub current: String,
    pub notes: Vec<String>,
    pub file: String,
    pub sha256: String,
    pub size: u64,
}

fn cmp_version(a: &str, b: &str) -> std::cmp::Ordering {
    let parse = |s: &str| -> Vec<u64> {
        s.trim_start_matches('v')
            .split(|c: char| !c.is_ascii_digit())
            .filter(|p| !p.is_empty())
            .filter_map(|p| p.parse::<u64>().ok())
            .collect()
    };
    let (va, vb) = (parse(a), parse(b));
    for i in 0..va.len().max(vb.len()) {
        let x = *va.get(i).unwrap_or(&0);
        let y = *vb.get(i).unwrap_or(&0);
        if x != y {
            return x.cmp(&y);
        }
    }
    std::cmp::Ordering::Equal
}

fn platform_asset(m: &Manifest) -> Option<AssetDef> {
    if cfg!(target_os = "android") {
        m.android.clone()
    } else if cfg!(target_os = "windows") {
        m.windows.clone()
    } else {
        m.linux.clone()
    }
}

fn fetch_one(src: &download::Source) -> Result<Manifest, String> {
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(4))
        .timeout_read(Duration::from_secs(6))
        .timeout(Duration::from_secs(8))
        .build();
    let resp = agent.get(&src.url).call().map_err(|e| format!("{e}"))?;
    let mut body = String::new();
    resp.into_reader()
        .take(256 * 1024)
        .read_to_string(&mut body)
        .map_err(|e| format!("{e}"))?;
    serde_json::from_str::<Manifest>(&body).map_err(|e| format!("清单格式错误（{e}）"))
}

/// 并发向所有源拉取更新清单，取版本号最高的那份（避免某个镜像缓存了旧清单）
fn fetch_manifest() -> Result<Manifest, String> {
    let custom = std::env::var("LIFEGROUTH_UPDATE_MIRROR").ok();
    let sources = download::candidates(UPDATE_MANIFEST_URL, custom);
    let results: Vec<(String, Result<Manifest, String>)> = std::thread::scope(|s| {
        let handles: Vec<_> = sources
            .iter()
            .map(|src| {
                let name = src.name.clone();
                let h = s.spawn(move || fetch_one(src).map(|m| (name, m)));
                h
            })
            .collect();
        handles
            .into_iter()
            .map(|h| match h.join() {
                Ok(Ok((name, m))) => (name, Ok(m)),
                Ok(Err(e)) => (String::new(), Err(e)),
                Err(_) => (String::new(), Err("线程异常".to_string())),
            })
            .collect()
    });
    let mut errors: Vec<String> = Vec::new();
    let mut best: Option<Manifest> = None;
    for (i, (_name, res)) in results.into_iter().enumerate() {
        match res {
            Ok(m) => {
                let newer = match &best {
                    None => true,
                    Some(b) => cmp_version(&m.version, &b.version) == std::cmp::Ordering::Greater,
                };
                if newer {
                    best = Some(m);
                }
            }
            Err(e) => errors.push(format!("{}：{e}", sources[i].name)),
        }
    }
    best.ok_or_else(|| format!("检查更新失败（{}）", errors.join("；")))
}

#[tauri::command]
pub fn app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    let current = app.package_info().version.to_string();
    let manifest = tauri::async_runtime::spawn_blocking(fetch_manifest)
        .await
        .map_err(|e| e.to_string())??;
    if cmp_version(&manifest.version, &current) != std::cmp::Ordering::Greater {
        return Ok(None);
    }
    let Some(asset) = platform_asset(&manifest) else {
        return Ok(None);
    };
    Ok(Some(UpdateInfo {
        version: manifest.version,
        current,
        notes: manifest.notes,
        file: asset.file,
        sha256: asset.sha256.to_lowercase(),
        size: asset.size,
    }))
}

fn safe_name(s: &str) -> Result<(), String> {
    if s.is_empty()
        || s.contains('/')
        || s.contains('\\')
        || s.contains("..")
        || s.chars().any(|c| c.is_whitespace())
    {
        return Err(format!("非法的文件名: {s}"));
    }
    Ok(())
}

fn file_sha256(path: &std::path::Path) -> Result<String, String> {
    let mut f = fs::File::open(path).map_err(|e| e.to_string())?;
    let mut h = Sha256::new();
    let mut buf = vec![0u8; 128 * 1024];
    loop {
        let n = f.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
    }
    let digest = h.finalize();
    Ok(digest.iter().map(|b| format!("{b:02x}")).collect())
}

#[tauri::command]
pub async fn download_update(
    app: AppHandle,
    version: String,
    file: String,
    sha256: String,
    size: u64,
) -> Result<String, String> {
    safe_name(&version)?;
    safe_name(&file)?;
    let sha_expected = sha256.to_lowercase();
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("无法确定缓存目录: {e}"))?
        .join("updates");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let dest = dir.join(&file);
    if dest.exists() {
        if let Ok(meta) = fs::metadata(&dest) {
            if meta.len() == size && file_sha256(&dest).ok().as_deref() == Some(sha_expected.as_str()) {
                return Ok(dest.to_string_lossy().into_owned());
            }
        }
        let _ = fs::remove_file(&dest);
    }
    let app2 = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        let url = format!("{RELEASE_DOWNLOAD_BASE}/v{version}/{file}");
        let custom = std::env::var("LIFEGROUTH_UPDATE_MIRROR").ok();
        let sources = download::candidates(&url, custom);
        let tmp = dir.join(format!("{file}.part"));
        let emit = |stage: &str, name: &str, received: u64, total: u64| {
            let _ = app2.emit(
                "update-progress",
                DownloadProgress {
                    stage: stage.to_string(),
                    file: name.to_string(),
                    received,
                    total,
                },
            );
        };
        let used = download::download_file(&sources, &tmp, &file, size, true, &emit)?;
        let got = file_sha256(&tmp)?;
        if got != sha_expected {
            let _ = fs::remove_file(&tmp);
            return Err(format!("安装包校验失败（SHA-256 不匹配，来源：{used}）"));
        }
        fs::rename(&tmp, &dest).map_err(|e| e.to_string())?;
        Ok(dest.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())??;
    let _ = app.emit(
        "update-progress",
        DownloadProgress {
            stage: "done".to_string(),
            file: String::new(),
            received: 1,
            total: 1,
        },
    );
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_compare() {
        use std::cmp::Ordering::*;
        assert_eq!(cmp_version("0.2.0", "0.1.0"), Greater);
        assert_eq!(cmp_version("v0.1.10", "0.1.9"), Greater);
        assert_eq!(cmp_version("0.1.0", "0.1"), Equal);
        assert_eq!(cmp_version("0.1.0", "0.1.1"), Less);
    }

    #[test]
    fn sha256_known_vector() {
        let p = std::env::temp_dir().join("lifegrouth_sha_test.bin");
        fs::write(&p, b"abc").unwrap();
        assert_eq!(
            file_sha256(&p).unwrap(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        let _ = fs::remove_file(&p);
    }
}
