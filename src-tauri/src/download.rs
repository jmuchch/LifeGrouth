//! 通用多源下载：镜像优先 + 测速排序 + 单源多连接分段下载 + 失败自动回退
//!
//! 针对 GitHub 资源在国内访问不稳定的问题：
//! 1. 同一路径改写成多个候选地址（自定义镜像 / 公共加速镜像 / 官方 GitHub）；
//! 2. 并发 Range 小流量测速，按吞吐从快到慢排序；
//! 3. 对选中的源用多条 HTTP Range 连接分段并行下载（服务端不支持 Range 时退回单连接）；
//! 4. 单个源停滞或均速过低/出错时，自动切换到下一个源；
//! 5. 由调用方做完整性校验（最小字节数 / 精确大小 / SHA-256）。

use std::fs::{self, File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// 公共加速前缀（拼在完整 GitHub 地址之前）；顺序仅作为测速失败时的兜底
pub const MIRROR_PREFIXES: &[(&str, &str)] = &[
    ("gh-proxy.com 镜像", "https://gh-proxy.com/"),
    ("ghproxy.net 镜像", "https://ghproxy.net/"),
    ("ghfast.top 镜像", "https://ghfast.top/"),
];

/// 分段下载连接数
const CONNECTIONS: usize = 4;
/// 每个分段的大小（4MB）
const CHUNK_SIZE: u64 = 4 * 1024 * 1024;
/// 低于该体积的文件直接单连接下载
const MULTI_MIN_BYTES: u64 = 2 * 1024 * 1024;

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

fn make_agent(connect_s: u64, read_s: u64) -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(connect_s))
        .timeout_read(Duration::from_secs(read_s))
        .build()
}

fn probe_one(src: &Source) -> Option<f64> {
    let agent = make_agent(4, 6);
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

/// 单连接顺序下载（不支持 Range 的源 / 小文件走这里）
fn download_single(
    url: &str,
    dest: &Path,
    file_label: &str,
    progress: &(dyn Fn(&str, &str, u64, u64) + Sync),
) -> Result<u64, String> {
    let agent = make_agent(15, 20);
    let resp = agent.get(url).call().map_err(|e| format!("{e}"))?;
    let total: u64 = resp
        .header("content-length")
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);
    let mut reader = resp.into_reader();
    let mut out = File::create(dest).map_err(|e| e.to_string())?;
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
        if el > 12.0 && (received as f64 / el) < 60.0 * 1024.0 {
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

/// 用一次 Range 请求探测文件总大小与是否支持分段
fn probe_size(url: &str) -> Result<Option<u64>, String> {
    let agent = make_agent(10, 15);
    let resp = agent
        .get(url)
        .set("Range", "bytes=0-0")
        .call()
        .map_err(|e| format!("{e}"))?;
    if resp.status() == 206 {
        let cr = resp.header("content-range").unwrap_or("").to_string();
        // 形如 "bytes 0-0/12345"
        if let Some(total) = cr.rsplit('/').next().and_then(|s| s.trim().parse::<u64>().ok()) {
            return Ok(Some(total));
        }
    }
    Ok(None)
}

fn download_chunk(
    agent: &ureq::Agent,
    url: &str,
    start: u64,
    end: u64,
    dest: &Path,
    cancel: &AtomicBool,
    received: &AtomicU64,
    file_label: &str,
    total: u64,
    progress: &(dyn Fn(&str, &str, u64, u64) + Sync),
) -> Result<(), String> {
    let expected = end - start + 1;
    let mut last_err = String::new();
    for attempt in 0..3 {
        if cancel.load(Ordering::SeqCst) {
            return Err("已取消".into());
        }
        if attempt > 0 {
            std::thread::sleep(Duration::from_millis(400 * attempt as u64));
        }
        let mut got_this: u64 = 0;
        let result = (|| -> Result<(), String> {
            let resp = agent
                .get(url)
                .set("Range", &format!("bytes={start}-{end}"))
                .call()
                .map_err(|e| format!("{e}"))?;
            if resp.status() != 206 {
                return Err(format!("服务端未按分段返回（HTTP {}）", resp.status()));
            }
            let mut reader = resp.into_reader();
            let mut f = OpenOptions::new()
                .write(true)
                .open(dest)
                .map_err(|e| e.to_string())?;
            f.seek(SeekFrom::Start(start)).map_err(|e| e.to_string())?;
            let mut buf = vec![0u8; 64 * 1024];
            let mut last_data = Instant::now();
            while got_this < expected {
                let want = (expected - got_this).min(buf.len() as u64) as usize;
                let n = reader
                    .read(&mut buf[..want])
                    .map_err(|e| format!("读取下载数据失败: {e}"))?;
                if n == 0 {
                    break;
                }
                f.write_all(&buf[..n]).map_err(|e| e.to_string())?;
                got_this += n as u64;
                last_data = Instant::now();
                let prev = received.fetch_add(n as u64, Ordering::SeqCst);
                let now = prev + n as u64;
                if now / (256 * 1024) != prev / (256 * 1024) {
                    progress("download", file_label, now.min(total), total);
                }
                if last_data.elapsed().as_secs() > 15 {
                    return Err("连接停滞超过 15 秒".into());
                }
            }
            if got_this != expected {
                return Err(format!("分段不完整：{got_this}/{expected} 字节"));
            }
            Ok(())
        })();
        match result {
            Ok(()) => return Ok(()),
            Err(e) => {
                // 回滚本次尝试已累计的进度，重试时重新累加
                if got_this > 0 {
                    received.fetch_sub(got_this, Ordering::SeqCst);
                }
                last_err = e;
            }
        }
    }
    Err(format!("分段 {start}-{end} 下载失败：{last_err}"))
}

/// 单源多连接分段下载；服务端不支持 Range 或文件较小时自动退回单连接
fn download_multi(
    src: &Source,
    dest: &Path,
    file_label: &str,
    progress: &(dyn Fn(&str, &str, u64, u64) + Sync),
) -> Result<u64, String> {
    let total = match probe_size(&src.url)? {
        Some(t) if t >= MULTI_MIN_BYTES => t,
        _ => return download_single(&src.url, dest, file_label, progress),
    };
    // 预分配目标文件
    {
        let f = File::create(dest).map_err(|e| e.to_string())?;
        f.set_len(total).map_err(|e| e.to_string())?;
    }
    let chunks = total.div_ceil(CHUNK_SIZE);
    let next = AtomicUsize::new(0);
    let received = AtomicU64::new(0);
    let cancel = AtomicBool::new(false);
    let first_err: Mutex<Option<String>> = Mutex::new(None);
    let agent = make_agent(15, 20);
    progress("download", file_label, 0, total);
    std::thread::scope(|s| {
        for _ in 0..CONNECTIONS.min(chunks as usize) {
            let agent = agent.clone();
            let url = src.url.as_str();
            let next = &next;
            let received = &received;
            let cancel = &cancel;
            let first_err = &first_err;
            s.spawn(move || loop {
                if cancel.load(Ordering::SeqCst) {
                    break;
                }
                let idx = next.fetch_add(1, Ordering::SeqCst) as u64;
                if idx >= chunks {
                    break;
                }
                let start = idx * CHUNK_SIZE;
                let end = (start + CHUNK_SIZE - 1).min(total - 1);
                if let Err(e) = download_chunk(
                    &agent, url, start, end, dest, cancel, received, file_label, total, progress,
                ) {
                    cancel.store(true, Ordering::SeqCst);
                    let mut g = first_err.lock().unwrap();
                    if g.is_none() {
                        *g = Some(e);
                    }
                    break;
                }
            });
        }
    });
    if let Some(e) = first_err.into_inner().unwrap() {
        return Err(e);
    }
    let got = received.load(Ordering::SeqCst);
    let len = fs::metadata(dest).map_err(|e| e.to_string())?.len();
    if len != total || got != total {
        return Err(format!("文件大小不一致：期望 {total} 字节，实际 {len}/{got}"));
    }
    progress("download", file_label, total, total);
    Ok(total)
}

/// 多源下载文件：可选先测速排序，再依次尝试（单源内多连接分段），失败自动切换下一个源。
/// 成功后 dest_tmp 即完整文件；返回实际使用的源名称。
/// `progress(stage, file_label, received, total)`，stage 取值：
/// probe / retry / download / fallback。
pub fn download_file(
    sources: &[Source],
    dest_tmp: &Path,
    file_label: &str,
    min_bytes: u64,
    speed_test: bool,
    progress: &(dyn Fn(&str, &str, u64, u64) + Sync),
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
        match download_multi(src, dest_tmp, file_label, progress) {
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
