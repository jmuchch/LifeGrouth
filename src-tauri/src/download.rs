//! 通用多源下载：镜像优先 + 测速排序 + 失败自动回退
//!
//! 针对 GitHub 资源在国内访问不稳定的问题：同一路径会被改写成多个候选地址
//! （公共加速镜像 + 官方 GitHub），先用 Range 小流量请求测速排序，再按顺序尝试。

use std::fs;
use std::io::{Read, Write};
use std::path::Path;
use std::time::{Duration, Instant};

/// 公共加速前缀（拼在完整 GitHub 地址之前）；顺序仅作为测速失败时的兜底
pub const MIRROR_PREFIXES: &[(&str, &str)] = &[
    ("gh-proxy.com 镜像", "https://gh-proxy.com/"),
    ("ghproxy.net 镜像", "https://ghproxy.net/"),
    ("ghfast.top 镜像", "https://ghfast.top/"),
];

#[derive(Clone, Debug)]
pub struct Source {
    pub name: String,
    pub url: String,
}

/// 生成候选下载源：自定义前缀（环境变量）→ 公共镜像 → 官方 GitHub
pub fn candidates(github_url: &str, custom_prefix: Option<String>) -> Vec<Source> {
    let mut out = Vec::new();
    if let Some(m) = custom_prefix {
        let m = m.trim().to_string();
        if !m.is_empty() {
            let prefix = if m.ends_with('/') { m } else { format!("{m}/") };
            out.push(Source {
                name: "自定义镜像".to_string(),
                url: format!("{prefix}{github_url}"),
            });
        }
    }
    for (name, prefix) in MIRROR_PREFIXES {
        out.push(Source {
            name: name.to_string(),
            url: format!("{prefix}{github_url}"),
        });
    }
    out.push(Source {
        name: "官方 GitHub".to_string(),
        url: github_url.to_string(),
    });
    out
}

fn probe_one(src: &Source) -> Option<f64> {
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(4))
        .timeout_read(Duration::from_secs(6))
        .timeout(Duration::from_secs(8))
        .build();
    let start = Instant::now();
    let resp = agent
        .get(&src.url)
        .set("Range", "bytes=0-131071")
        .call()
        .ok()?;
    if !(200..300).contains(&resp.status()) {
        return None;
    }
    let mut reader = resp.into_reader();
    let mut buf = [0u8; 16 * 1024];
    let mut got: u64 = 0;
    while got < 128 * 1024 {
        match reader.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => got += n as u64,
            Err(_) => break,
        }
    }
    if got < 8 * 1024 {
        return None;
    }
    let el = start.elapsed().as_secs_f64().max(0.001);
    Some(got as f64 / el)
}

/// 并发探测各下载源的吞吐，返回按速度从快到慢排序的结果；
/// 全部失败时退回默认顺序（自定义 → 镜像 → 官方）。
pub fn probe_and_order(sources: &[Source]) -> Vec<Source> {
    if sources.len() <= 1 {
        return sources.to_vec();
    }
    let scores: Vec<Option<f64>> = std::thread::scope(|s| {
        let handles: Vec<_> = sources
            .iter()
            .map(|src| s.spawn(move || probe_one(src)))
            .collect();
        handles
            .into_iter()
            .map(|h| h.join().unwrap_or(None))
            .collect()
    });
    let mut ranked: Vec<(usize, f64)> = scores
        .iter()
        .enumerate()
        .filter_map(|(i, sc)| sc.map(|v| (i, v)))
        .collect();
    if ranked.is_empty() {
        return sources.to_vec();
    }
    ranked.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    ranked
        .into_iter()
        .map(|(i, _)| sources[i].clone())
        .collect()
}

fn try_download(
    url: &str,
    dest_tmp: &Path,
    file_label: &str,
    progress: &dyn Fn(&str, &str, u64, u64),
) -> Result<u64, String> {
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(15))
        .timeout_read(Duration::from_secs(20))
        .build();
    let resp = agent.get(url).call().map_err(|e| format!("{e}"))?;
    let total: u64 = resp
        .header("content-length")
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);
    let mut reader = resp.into_reader();
    let mut out = fs::File::create(dest_tmp).map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; 128 * 1024];
    let mut received: u64 = 0;
    let mut last_emit: u64 = 0;
    let started = Instant::now();
    let mut last_data = Instant::now();
    progress("download", file_label, 0, total);
    loop {
        let n = reader
            .read(&mut buf)
            .map_err(|e| format!("读取下载数据失败: {e}"))?;
        if n == 0 {
            break;
        }
        out.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        received += n as u64;
        last_data = Instant::now();
        if received - last_emit >= 256 * 1024 {
            last_emit = received;
            progress("download", file_label, received, total);
        }
        // 某个镜像可能一开始很快、随后被限速：停滞或均速过低时放弃，换下一个源
        if last_data.elapsed().as_secs() > 15 {
            return Err("连接停滞超过 15 秒".into());
        }
        let el = started.elapsed().as_secs_f64();
        if el > 12.0 && (received as f64 / el) < 80.0 * 1024.0 {
            return Err(format!(
                "下载速度过慢（均速 {:.0} KB/s）",
                received as f64 / el / 1024.0
            ));
        }
    }
    if total > 0 && received != total {
        return Err(format!("连接中断：{received}/{total} 字节"));
    }
    progress("download", file_label, received, total.max(received));
    Ok(received)
}

/// 多源下载文件：可选先测速排序，再依次尝试，失败自动切换下一个源。
/// 成功后 dest_tmp 即完整文件；返回实际使用的源名称。
/// `progress(stage, file_label, received, total)`，stage 取值：
/// probe / retry / download / fallback。
pub fn download_file(
    sources: &[Source],
    dest_tmp: &Path,
    file_label: &str,
    min_bytes: u64,
    speed_test: bool,
    progress: &dyn Fn(&str, &str, u64, u64),
) -> Result<String, String> {
    if let Some(parent) = dest_tmp.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let ordered = if speed_test {
        progress("probe", file_label, 0, 0);
        probe_and_order(sources)
    } else {
        sources.to_vec()
    };
    let mut errors: Vec<String> = Vec::new();
    for (i, src) in ordered.iter().enumerate() {
        let _ = fs::remove_file(dest_tmp);
        progress("retry", &src.name, 0, 0);
        match try_download(&src.url, dest_tmp, file_label, progress) {
            Ok(received) if received >= min_bytes => return Ok(src.name.clone()),
            Ok(received) => {
                errors.push(format!("{} 文件不完整（{} 字节）", src.name, received));
                let _ = fs::remove_file(dest_tmp);
            }
            Err(e) => {
                errors.push(format!("{}：{}", src.name, e));
                let _ = fs::remove_file(dest_tmp);
            }
        }
        if i + 1 < ordered.len() {
            progress("fallback", &src.name, 0, 0);
        }
    }
    Err(format!(
        "{file_label} 所有下载源均失败（{}）",
        errors.join("；")
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn candidates_order() {
        let c = candidates("https://github.com/a/b", Some("https://my.mirror".into()));
        assert_eq!(c.first().unwrap().name, "自定义镜像");
        assert_eq!(c.first().unwrap().url, "https://my.mirror/https://github.com/a/b");
        assert_eq!(c.last().unwrap().name, "官方 GitHub");
        assert_eq!(c.len(), 5);
    }
}
