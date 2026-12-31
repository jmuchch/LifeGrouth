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

/// Android 上内容库作为 APK 资源（assets/resources/lifestudy.db）打包，APK 会对其压缩；
/// 首次启动通过 AssetManager 读取并释放到应用数据目录，避免再编进原生库造成重复打包
#[cfg(target_os = "android")]
const DB_ASSET_PATH: &str = "resources/lifestudy.db";

#[cfg(target_os = "android")]
fn extract_db_from_asset(dst: &std::path::Path) -> Result<(), String> {
    use jni::objects::{JObject, JValue};
    use jni::sys::jobject;
    use jni::JavaVM;
    use std::io::Write;

    let ctx = ndk_context::android_context();
    let vm = unsafe { JavaVM::from_raw(ctx.vm().cast()) }
        .map_err(|e| format!("获取 Android JVM 失败: {e}"))?;
    let mut env = vm
        .attach_current_thread()
        .map_err(|e| format!("附加 Android JVM 线程失败: {e}"))?;
    let activity = unsafe { JObject::from_raw(ctx.context() as jobject) };
    let assets = env
        .call_method(&activity, "getAssets", "()Landroid/content/res/AssetManager;", &[])
        .and_then(|v| v.l())
        .map_err(|e| format!("获取 AssetManager 失败: {e}"))?;
    let name = env
        .new_string(DB_ASSET_PATH)
        .map_err(|e| format!("创建资源路径失败: {e}"))?;
    let input = env
        .call_method(
            &assets,
            "open",
            "(Ljava/lang/String;)Ljava/io/InputStream;",
            &[JValue::Object(&name)],
        )
        .and_then(|v| v.l())
        .map_err(|e| format!("打开 APK 内内容数据库失败: {e}"))?;

    let tmp = dst.with_file_name("lifestudy.db.tmp");
    let mut file = std::fs::File::create(&tmp).map_err(|e| format!("创建数据库文件失败: {e}"))?;
    let chunk_size = 1usize << 20;
    let buf = env
        .new_byte_array(chunk_size as i32)
        .map_err(|e| format!("分配读取缓冲失败: {e}"))?;
    let mut chunk = vec![0i8; chunk_size];
    loop {
        let n = env
            .call_method(&input, "read", "([B)I", &[JValue::Object(&buf)])
            .and_then(|v| v.i())
            .map_err(|e| format!("读取 APK 内内容数据库失败: {e}"))?;
        if n <= 0 {
            break;
        }
        let n = n as usize;
        env.get_byte_array_region(&buf, 0, &mut chunk[..n])
            .map_err(|e| format!("读取 APK 内内容数据库失败: {e}"))?;
        let bytes = unsafe { std::slice::from_raw_parts(chunk.as_ptr() as *const u8, n) };
        file.write_all(bytes).map_err(|e| format!("写入数据库失败: {e}"))?;
    }
    file.flush().map_err(|e| format!("写入数据库失败: {e}"))?;
    drop(file);
    let _ = env.call_method(&input, "close", "()V", &[]);
    std::fs::rename(&tmp, dst).map_err(|e| format!("替换数据库文件失败: {e}"))?;
    Ok(())
}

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
        let expected_len: u64 = env!("LIFEGROUTH_DB_LEN").parse().unwrap_or(0);
        let need_write = match std::fs::metadata(&dst) {
            Ok(m) => m.len() != expected_len,
            Err(_) => true,
        };
        if need_write {
            extract_db_from_asset(&dst)?;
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
