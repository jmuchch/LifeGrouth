use serde::Serialize;
use sherpa_onnx::{
    GenerationConfig, OfflineTts, OfflineTtsConfig, OfflineTtsModelConfig,
    OfflineTtsZipvoiceModelConfig,
};
use std::fs;
use std::io::{self, Cursor, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::{AppHandle, Emitter, Manager};

const ZIP_URL: &str = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/sherpa-onnx-zipvoice-distill-int8-zh-en-emilia.tar.bz2";
const VOCOS_URL: &str = "https://github.com/k2-fsa/sherpa-onnx/releases/download/vocoder-models/vocos_24khz.onnx";
const REF_WAV: &[u8] = include_bytes!("../resources/voices/mat020-ref-clip.wav");
const REF_TEXT: &str = include_str!("../resources/voices/mat020-ref-clip.txt");

pub struct TtsState {
    pub inner: Arc<TtsInner>,
}

pub struct TtsInner {
    model: Mutex<Option<OfflineTts>>,
    downloading: AtomicBool,
}

impl TtsState {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(TtsInner {
                model: Mutex::new(None),
                downloading: AtomicBool::new(false),
            }),
        }
    }
}

#[derive(Serialize, Clone)]
pub struct TtsStatus {
    pub installed: bool,
    pub downloading: bool,
    pub loaded: bool,
    pub model_dir: String,
}

#[derive(Serialize, Clone)]
pub struct DownloadProgress {
    pub stage: String,
    pub file: String,
    pub received: u64,
    pub total: u64,
}

pub fn model_dir(app: &AppHandle) -> PathBuf {
    if let Ok(d) = std::env::var("LIFEGROUTH_TTS_MODEL_DIR") {
        if !d.is_empty() {
            return PathBuf::from(d);
        }
    }
    app.path()
        .app_data_dir()
        .map(|d| d.join("models").join("zipvoice"))
        .unwrap_or_else(|_| PathBuf::from("models/zipvoice"))
}

fn is_installed(dir: &Path) -> bool {
    [
        "encoder.int8.onnx",
        "decoder.int8.onnx",
        "tokens.txt",
        "lexicon.txt",
        "vocos_24khz.onnx",
    ]
    .iter()
    .all(|f| dir.join(f).exists())
}

fn ref_voice() -> &'static (Vec<f32>, i32, String) {
    static REF: OnceLock<(Vec<f32>, i32, String)> = OnceLock::new();
    REF.get_or_init(|| {
        let mut reader = hound::WavReader::new(Cursor::new(REF_WAV)).expect("ref wav");
        let spec = reader.spec();
        let samples: Vec<f32> = match (spec.sample_format, spec.bits_per_sample) {
            (hound::SampleFormat::Int, 16) => reader
                .samples::<i16>()
                .map(|s| s.unwrap_or(0) as f32 / 32768.0)
                .collect(),
            (hound::SampleFormat::Float, 32) => {
                reader.samples::<f32>().map(|s| s.unwrap_or(0.0)).collect()
            }
            _ => reader.samples::<i32>().map(|s| s.unwrap_or(0) as f32).collect(),
        };
        let text = REF_TEXT.trim().to_string();
        (samples, spec.sample_rate as i32, text)
    })
}

fn create_tts(dir: &Path) -> Option<OfflineTts> {
    let threads = std::thread::available_parallelism()
        .map(|n| n.get().min(4) as i32)
        .unwrap_or(4);
    let cfg = OfflineTtsConfig {
        model: OfflineTtsModelConfig {
            zipvoice: OfflineTtsZipvoiceModelConfig {
                tokens: Some(dir.join("tokens.txt").to_string_lossy().into_owned()),
                encoder: Some(dir.join("encoder.int8.onnx").to_string_lossy().into_owned()),
                decoder: Some(dir.join("decoder.int8.onnx").to_string_lossy().into_owned()),
                vocoder: Some(dir.join("vocos_24khz.onnx").to_string_lossy().into_owned()),
                data_dir: Some(dir.join("espeak-ng-data").to_string_lossy().into_owned()),
                lexicon: Some(dir.join("lexicon.txt").to_string_lossy().into_owned()),
                feat_scale: 0.1,
                t_shift: 0.5,
                target_rms: 0.1,
                guidance_scale: 1.0,
            },
            num_threads: threads,
            debug: false,
            provider: Some("cpu".into()),
            ..Default::default()
        },
        max_num_sentences: 1,
        ..Default::default()
    };
    OfflineTts::create(&cfg)
}

fn encode_wav(samples: &[f32], sample_rate: i32) -> Vec<u8> {
    let data_len = (samples.len() * 2) as u32;
    let mut out = Vec::with_capacity(44 + data_len as usize);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(36 + data_len).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes()); // PCM
    out.extend_from_slice(&1u16.to_le_bytes()); // mono
    out.extend_from_slice(&(sample_rate as u32).to_le_bytes());
    out.extend_from_slice(&((sample_rate as u32) * 2).to_le_bytes());
    out.extend_from_slice(&2u16.to_le_bytes());
    out.extend_from_slice(&16u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data_len.to_le_bytes());
    for &s in samples {
        let v = (s.clamp(-1.0, 1.0) * 32767.0) as i16;
        out.extend_from_slice(&v.to_le_bytes());
    }
    out
}

#[tauri::command]
pub fn tts_status(app: AppHandle, state: tauri::State<'_, TtsState>) -> TtsStatus {
    let dir = model_dir(&app);
    let loaded = state
        .inner
        .model
        .lock()
        .map(|g| g.is_some())
        .unwrap_or(false);
    TtsStatus {
        installed: is_installed(&dir),
        downloading: state.inner.downloading.load(Ordering::SeqCst),
        loaded,
        model_dir: dir.to_string_lossy().into_owned(),
    }
}

fn emit_progress(app: &AppHandle, stage: &str, file: &str, received: u64, total: u64) {
    let _ = app.emit(
        "tts-download",
        DownloadProgress {
            stage: stage.to_string(),
            file: file.to_string(),
            received,
            total,
        },
    );
}

fn download_file(
    app: &AppHandle,
    url: &str,
    dest_tmp: &Path,
    stage: &str,
    file_label: &str,
) -> Result<(), String> {
    if let Some(parent) = dest_tmp.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let resp = ureq::get(url)
        .call()
        .map_err(|e| format!("下载失败({file_label}): {e}"))?;
    let total: u64 = resp
        .header("content-length")
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);
    let mut reader = resp.into_reader();
    let mut out = fs::File::create(dest_tmp).map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; 128 * 1024];
    let mut received: u64 = 0;
    let mut last_emit: u64 = 0;
    emit_progress(app, stage, file_label, 0, total);
    loop {
        let n = reader.read(&mut buf).map_err(|e| format!("读取下载数据失败: {e}"))?;
        if n == 0 {
            break;
        }
        out.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        received += n as u64;
        if received - last_emit >= 256 * 1024 {
            last_emit = received;
            emit_progress(app, stage, file_label, received, total);
        }
    }
    emit_progress(app, stage, file_label, received, total.max(received));
    Ok(())
}

fn extract_archive(archive: &Path, dest: &Path) -> Result<(), String> {
    fs::create_dir_all(dest).map_err(|e| e.to_string())?;
    let f = fs::File::open(archive).map_err(|e| e.to_string())?;
    let dec = bzip2::read::BzDecoder::new(io::BufReader::new(f));
    let mut ar = tar::Archive::new(dec);
    let entries = ar.entries().map_err(|e| e.to_string())?;
    for entry in entries {
        let mut e = entry.map_err(|e| e.to_string())?;
        let path = e.path().map_err(|e| e.to_string())?.into_owned();
        let mut comps: Vec<Component> = path.components().skip(1).collect();
        if comps.is_empty() {
            continue;
        }
        if comps.iter().any(|c| !matches!(c, Component::Normal(_))) {
            continue;
        }
        let rel: PathBuf = comps.drain(..).collect();
        let out_path = dest.join(&rel);
        if e.header().entry_type().is_dir() {
            fs::create_dir_all(&out_path).map_err(|e| e.to_string())?;
        } else if e.header().entry_type().is_file() {
            if let Some(p) = out_path.parent() {
                fs::create_dir_all(p).map_err(|e| e.to_string())?;
            }
            let mut out = fs::File::create(&out_path).map_err(|e| e.to_string())?;
            io::copy(&mut e, &mut out).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn tts_download_model(app: AppHandle, state: tauri::State<'_, TtsState>) -> Result<(), String> {
    let inner = state.inner.clone();
    if inner.downloading.swap(true, Ordering::SeqCst) {
        return Err("语音模型正在下载中".into());
    }
    let dir = model_dir(&app);
    let app2 = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let archive_tmp = dir.join("zipvoice.tar.bz2.part");
        download_file(&app2, ZIP_URL, &archive_tmp, "download", "语音模型 (109MB)", )?;
        emit_progress(&app2, "extract", "语音模型", 0, 0);
        extract_archive(&archive_tmp, &dir)?;
        let _ = fs::remove_file(&archive_tmp);
        let vocos_tmp = dir.join("vocos_24khz.onnx.part");
        download_file(&app2, VOCOS_URL, &vocos_tmp, "download", "声码器 (54MB)")?;
        fs::rename(&vocos_tmp, dir.join("vocos_24khz.onnx")).map_err(|e| e.to_string())?;
        if !is_installed(&dir) {
            return Err("语音模型解压后不完整".into());
        }
        emit_progress(&app2, "done", "", 1, 1);
        Ok(())
    })
    .await;
    inner.downloading.store(false, Ordering::SeqCst);
    match result {
        Ok(Ok(())) => Ok(()),
        Ok(Err(e)) => Err(e),
        Err(e) => Err(format!("下载任务异常: {e}")),
    }
}

#[tauri::command]
pub async fn tts_remove_model(app: AppHandle, state: tauri::State<'_, TtsState>) -> Result<(), String> {
    let inner = state.inner.clone();
    let dir = model_dir(&app);
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        {
            let mut g = inner.model.lock().map_err(|_| "状态锁失败".to_string())?;
            *g = None;
        }
        if dir.exists() {
            fs::remove_dir_all(&dir).map_err(|e| e.to_string())?;
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 清理模型词表不支持的标点（引号、括号等），避免出现 “Failed to convert” 丢字
fn sanitize_for_tts(text: &str) -> String {
    text.chars()
        .filter(|c| !matches!(c,
            '‘' | '’' | '“' | '”' | '「' | '」' | '『' | '』' | '《' | '》' | '〈' | '〉' |
            '【' | '】' | '（' | '）' | '(' | ')' | '［' | '］' | '　' | '\u{feff}'))
        .collect::<String>()
        .trim()
        .to_string()
}

/// 合成单句语音，返回 24kHz 单声道 16-bit WAV 字节
#[tauri::command]
pub async fn tts_speak(
    app: AppHandle,
    state: tauri::State<'_, TtsState>,
    text: String,
) -> Result<tauri::ipc::Response, String> {
    let inner = state.inner.clone();
    let dir = model_dir(&app);
    let text = sanitize_for_tts(&text);
    if text.is_empty() {
        return Err("空文本".into());
    }
    let bytes = tauri::async_runtime::spawn_blocking(move || -> Result<Vec<u8>, String> {
        if !is_installed(&dir) {
            return Err("语音模型尚未下载".into());
        }
        let mut guard = inner.model.lock().map_err(|_| "语音引擎锁失败".to_string())?;
        if guard.is_none() {
            let tts = create_tts(&dir).ok_or_else(|| "初始化语音模型失败".to_string())?;
            *guard = Some(tts);
        }
        let tts = guard.as_ref().unwrap();
        let (ref_samples, ref_sr, ref_text) = ref_voice();
        let gcfg = GenerationConfig {
            reference_audio: Some(ref_samples.clone()),
            reference_sample_rate: *ref_sr,
            reference_text: Some(ref_text.clone()),
            num_steps: 4,
            speed: 1.0,
            silence_scale: 0.2,
            ..Default::default()
        };
        let audio = tts
            .generate_with_config(&text, &gcfg, None::<fn(&[f32], f32) -> bool>)
            .ok_or_else(|| "语音合成失败".to_string())?;
        Ok(encode_wav(audio.samples(), audio.sample_rate()))
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_punctuation() {
        assert_eq!(sanitize_for_tts("‘起初神创造诸天与地。’"), "起初神创造诸天与地。");
        assert_eq!(sanitize_for_tts("（约六63。）"), "约六63。");
    }

    #[test]
    fn zipvoice_roundtrip() {
        let Ok(dir) = std::env::var("LIFEGROUTH_TEST_TTS_DIR") else { return; };
        let tts = create_tts(Path::new(&dir)).expect("create tts");
        let (ref_samples, sr, ref_text) = ref_voice();
        let gcfg = GenerationConfig {
            reference_audio: Some(ref_samples.clone()),
            reference_sample_rate: *sr,
            reference_text: Some(ref_text.clone()),
            num_steps: 4,
            speed: 1.0,
            ..Default::default()
        };
        let audio = tts
            .generate_with_config("圣经乃是神的呼出。它不单是神的话，或神的思想，更是神的呼出。", &gcfg, None::<fn(&[f32], f32) -> bool>)
            .expect("generate");
        assert!(audio.samples().len() > audio.sample_rate() as usize, "audio too short");
        let wav = encode_wav(audio.samples(), audio.sample_rate());
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(wav.len(), 44 + audio.samples().len() * 2);
    }
}
