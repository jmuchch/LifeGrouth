mod db;
mod download;
mod tts;
mod update;

use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

pub struct DbState {
    pub db: Mutex<rusqlite::Connection>,
}

/// Android 上 APK 资源不是普通文件路径，内容库直接编进原生库，首次启动写入应用数据目录
#[cfg(target_os = "android")]
const EMBEDDED_DB: &[u8] = include_bytes!("../resources/lifestudy.db");

fn resolve_db(app: &AppHandle) -> Result<PathBuf, String> {
    if let Ok(p) = std::env::var("LIFEGROUTH_DB") {
        if !p.is_empty() {
            return Ok(PathBuf::from(p));
        }
    }
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法确定应用数据目录: {e}"))?;
    std::fs::create_dir_all(&data_dir).ok();
    let dst = data_dir.join("lifestudy.db");
    #[cfg(target_os = "android")]
    {
        let need_write = match std::fs::metadata(&dst) {
            Ok(m) => m.len() != EMBEDDED_DB.len() as u64,
            Err(_) => true,
        };
        if need_write {
            std::fs::write(&dst, EMBEDDED_DB).map_err(|e| format!("释放内容数据库失败: {e}"))?;
        }
        return Ok(dst);
    }
    #[cfg(not(target_os = "android"))]
    {
    if dst.exists() {
        return Ok(dst);
    }
    // 1) 安装包资源目录  2) 开发时编译期资源目录
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(res) = app.path().resource_dir() {
        candidates.push(res.join("resources").join("lifestudy.db"));
        candidates.push(res.join("lifestudy.db"));
    }
    candidates.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources").join("lifestudy.db"));
    for src in candidates {
        if src.exists() {
            std::fs::copy(&src, &dst).map_err(|e| format!("复制内容数据库失败: {e}"))?;
            return Ok(dst);
        }
    }
    Err("找不到内容数据库 lifestudy.db".into())
    }
}

#[tauri::command]
fn app_platform() -> String {
    std::env::consts::OS.to_string()
}

#[tauri::command]
fn get_library(state: State<'_, DbState>, lang: String) -> Result<db::Library, String> {
    let conn = state.db.lock().map_err(|_| "数据库锁失败".to_string())?;
    db::get_library(&conn, &lang)
}

#[tauri::command]
fn get_chapter(state: State<'_, DbState>, lang: String, bi: i32, ch: i32) -> Result<db::Chapter, String> {
    let conn = state.db.lock().map_err(|_| "数据库锁失败".to_string())?;
    db::get_chapter(&conn, &lang, bi, ch)
}

#[tauri::command]
fn search(state: State<'_, DbState>, lang: String, q: String, sync: bool) -> Result<db::SearchResult, String> {
    let conn = state.db.lock().map_err(|_| "数据库锁失败".to_string())?;
    db::search(&conn, &lang, &q, sync)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let handle = app.handle();
            let path = resolve_db(handle)?;
            let conn = db::open(&path)?;
            app.manage(DbState { db: Mutex::new(conn) });
            app.manage(tts::TtsState::new());
            // 清理已移除引擎（Matcha / AISHELL-3）遗留的模型目录，避免占用存储空间
            if let Ok(base) = app.path().app_data_dir() {
                for name in ["matcha", "aishell3"] {
                    let p = base.join("models").join(name);
                    if p.is_dir() {
                        let _ = std::fs::remove_dir_all(&p);
                    }
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_platform,
            get_library,
            get_chapter,
            search,
            tts::tts_status,
            tts::tts_download_model,
            tts::tts_remove_model,
            tts::tts_speak,
            update::app_version,
            update::check_update,
            update::download_update
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
