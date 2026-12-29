use crate::download;
use serde::Serialize;
use sherpa_onnx::{
    GenerationConfig, OfflineTts, OfflineTtsConfig, OfflineTtsMatchaModelConfig,
    OfflineTtsModelConfig, OfflineTtsVitsModelConfig, OfflineTtsZipvoiceModelConfig,
};
use std::fs;
use std::io::{self, Cursor};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::{AppHandle, Emitter, Manager};

const RELEASE_BASE: &str = "https://github.com/k2-fsa/sherpa-onnx/releases/download/";
// MeloTTS 中英文（VITS 女声）：约 159MB，音质较好、速度较快（桌面 4 线程 RTF≈0.19），默认
const MELO_PATH: &str = "tts-models/vits-melo-tts-zh_en.tar.bz2";
const MELO_MIN_BYTES: u64 = 120 * 1024 * 1024;
// 男声（AISHELL-3 多说话人 VITS）：约 32MB，速度极快（桌面 4 线程 RTF≈0.015）
const AISHELL3_PATH: &str = "tts-models/vits-icefall-zh-aishell3.tar.bz2";
const AISHELL3_MIN_BYTES: u64 = 20 * 1024 * 1024;
/// AISHELL-3 默认男声（speakers.txt 第 74 项，基频约 111Hz）；可按试听结果调整
const AISHELL3_MALE_SID: i32 = 74;
// 轻量快速（Matcha 中文女声）：模型约 72MB + 声码器约 4MB，手机上也很快
const MATCHA_PATH: &str = "tts-models/matcha-icefall-zh-baker.tar.bz2";
const HIFIGAN_PATH: &str = "vocoder-models/hifigan_v2.onnx";
const MATCHA_MIN_BYTES: u64 = 60 * 1024 * 1024;
const HIFIGAN_MIN_BYTES: u64 = 2 * 1024 * 1024;
// 高保真克隆（ZipVoice，仿 Mat-020 音色）：模型约 109MB + 声码器约 54MB，速度较慢
const ZIP_PATH: &str = "tts-models/sherpa-onnx-zipvoice-distill-int8-zh-en-emilia.tar.bz2";
const VOCOS_PATH: &str = "vocoder-models/vocos_24khz.onnx";
const ZIP_MIN_BYTES: u64 = 80 * 1024 * 1024;
const VOCOS_MIN_BYTES: u64 = 30 * 1024 * 1024;

/// 离线朗读引擎
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Engine {
    /// MeloTTS 中文+英文（单女声 VITS），音质较好、速度较快，默认
    Melo,
    /// ZipVoice 零样本克隆（仿 Mat-020 音色），音质最好、速度较慢（性能好的手机可用）
    Clone,
    /// AISHELL-3 中文男声（VITS 多说话人），体积最小、速度最快
    Male,
    /// Matcha（Baker 中文女声），体积小、速度快
    Fast,
}

impl Engine {
    fn parse(s: &str) -> Result<Self, String> {
        match s {
            "" | "melo" | "melotts" => Ok(Engine::Melo),
            "clone" | "zipvoice" => Ok(Engine::Clone),
            "male" | "aishell3" => Ok(Engine::Male),
            "matcha" | "fast" => Ok(Engine::Fast),
            other => Err(format!("未知语音引擎: {other}")),
        }
    }
    fn dir_name(self) -> &'static str {
        match self {
            Engine::Melo => "melo",
            Engine::Male => "aishell3",
            Engine::Fast => "matcha",
            Engine::Clone => "zipvoice",
        }
    }
    fn id(self) -> &'static str {
        match self {
            Engine::Melo => "melo",
            Engine::Male => "male",
            Engine::Fast => "matcha",
            Engine::Clone => "clone",
        }
    }
}
const REF_WAV: &[u8] = include_bytes!("../resources/voices/mat020-ref-clip.wav");
const REF_TEXT: &str = include_str!("../resources/voices/mat020-ref-clip.txt");

pub struct TtsState {
    pub inner: Arc<TtsInner>,
}

pub struct TtsInner {
    model: Mutex<Option<(Engine, OfflineTts)>>,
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
    pub engine: String,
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

pub fn model_dir(app: &AppHandle, engine: Engine) -> PathBuf {
    // 兼容旧环境变量：指定模型目录时仅对 ZipVoice 克隆引擎生效
    if engine == Engine::Clone {
        if let Ok(d) = std::env::var("LIFEGROUTH_TTS_MODEL_DIR") {
            if !d.is_empty() {
                return PathBuf::from(d);
            }
        }
    }
    app.path()
        .app_data_dir()
        .map(|d| d.join("models").join(engine.dir_name()))
        .unwrap_or_else(|_| PathBuf::from("models").join(engine.dir_name()))
}

fn is_installed(dir: &Path, engine: Engine) -> bool {
    let files: &[&str] = match engine {
        Engine::Melo => &[
            "model.onnx",
            "lexicon.txt",
            "tokens.txt",
            "phone.fst",
            "date.fst",
            "number.fst",
            "new_heteronym.fst",
        ],
        Engine::Male => &[
            "model.onnx",
            "lexicon.txt",
            "tokens.txt",
            "phone.fst",
            "date.fst",
            "number.fst",
            "new_heteronym.fst",
        ],
        Engine::Fast => &[
            "model-steps-3.onnx",
            "hifigan_v2.onnx",
            "lexicon.txt",
            "tokens.txt",
            "phone.fst",
            "date.fst",
            "number.fst",
        ],
        Engine::Clone => &[
            "encoder.int8.onnx",
            "decoder.int8.onnx",
            "tokens.txt",
            "lexicon.txt",
            "vocos_24khz.onnx",
        ],
    };
    let need_dict = matches!(engine, Engine::Fast | Engine::Melo);
    files.iter().all(|f| dir.join(f).exists()) && (!need_dict || dir.join("dict").is_dir())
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

fn create_tts(dir: &Path, engine: Engine) -> Option<OfflineTts> {
    // 桌面 4 线程最优（8 线程反而更慢）；手机大小核同理
    let threads = std::thread::available_parallelism()
        .map(|n| n.get().min(4) as i32)
        .unwrap_or(4);
    let p = |name: &str| dir.join(name).to_string_lossy().into_owned();
    let mut model = OfflineTtsModelConfig {
        num_threads: threads,
        debug: false,
        provider: Some("cpu".into()),
        ..Default::default()
    };
    let mut rule_fsts: Option<String> = None;
    match engine {
        Engine::Melo => {
            model.vits = OfflineTtsVitsModelConfig {
                model: Some(p("model.onnx")),
                lexicon: Some(p("lexicon.txt")),
                tokens: Some(p("tokens.txt")),
                dict_dir: Some(p("dict")),
                noise_scale: 0.667,
                noise_scale_w: 0.8,
                length_scale: 1.0,
                ..Default::default()
            };
            rule_fsts = Some(format!(
                "{},{},{},{}",
                p("phone.fst"),
                p("date.fst"),
                p("number.fst"),
                p("new_heteronym.fst")
            ));
        }
        Engine::Male => {
            model.vits = OfflineTtsVitsModelConfig {
                model: Some(p("model.onnx")),
                lexicon: Some(p("lexicon.txt")),
                tokens: Some(p("tokens.txt")),
                noise_scale: 0.667,
                noise_scale_w: 0.8,
                length_scale: 1.0,
                ..Default::default()
            };
            rule_fsts = Some(format!(
                "{},{},{},{}",
                p("phone.fst"),
                p("date.fst"),
                p("number.fst"),
                p("new_heteronym.fst")
            ));
        }
        Engine::Fast => {
            model.matcha = OfflineTtsMatchaModelConfig {
                acoustic_model: Some(p("model-steps-3.onnx")),
                vocoder: Some(p("hifigan_v2.onnx")),
                lexicon: Some(p("lexicon.txt")),
                tokens: Some(p("tokens.txt")),
                dict_dir: Some(p("dict")),
                noise_scale: 0.667,
                length_scale: 1.0,
                ..Default::default()
            };
            rule_fsts = Some(format!("{},{},{}", p("phone.fst"), p("date.fst"), p("number.fst")));
        }
        Engine::Clone => {
            model.zipvoice = OfflineTtsZipvoiceModelConfig {
                tokens: Some(p("tokens.txt")),
                encoder: Some(p("encoder.int8.onnx")),
                decoder: Some(p("decoder.int8.onnx")),
                vocoder: Some(p("vocos_24khz.onnx")),
                data_dir: Some(p("espeak-ng-data")),
                lexicon: Some(p("lexicon.txt")),
                feat_scale: 0.1,
                t_shift: 0.5,
                target_rms: 0.1,
                guidance_scale: 1.0,
            };
        }
    }
    let cfg = OfflineTtsConfig {
        model,
        rule_fsts,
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
pub fn tts_status(app: AppHandle, state: tauri::State<'_, TtsState>, engine: String) -> Result<TtsStatus, String> {
    let engine = Engine::parse(&engine)?;
    let dir = model_dir(&app, engine);
    let loaded = state
        .inner
        .model
        .lock()
        .map(|g| g.as_ref().map(|(e, _)| *e == engine).unwrap_or(false))
        .unwrap_or(false);
    Ok(TtsStatus {
        engine: engine.id().to_string(),
        installed: is_installed(&dir, engine),
        downloading: state.inner.downloading.load(Ordering::SeqCst),
        loaded,
        model_dir: dir.to_string_lossy().into_owned(),
    })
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

/// 从 GitHub Releases 路径下载文件（多源测速 + 失败自动回退）
fn download_github(
    app: &AppHandle,
    path: &str,
    dest_tmp: &Path,
    file_label: &str,
    min_bytes: u64,
) -> Result<String, String> {
    let full = format!("{RELEASE_BASE}{path}");
    let custom = std::env::var("LIFEGROUTH_TTS_MIRROR").ok();
    let sources = download::candidates(&full, custom);
    let emit = |stage: &str, file: &str, received: u64, total: u64| {
        emit_progress(app, stage, file, received, total)
    };
    download::download_file(&sources, dest_tmp, file_label, min_bytes, true, &emit)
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
        // rule.far 约 180MB，本应用未使用（只用到各 .fst 规则文件），跳过以节省手机存储
        if rel == Path::new("rule.far") {
            continue;
        }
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
pub async fn tts_download_model(
    app: AppHandle,
    state: tauri::State<'_, TtsState>,
    engine: String,
) -> Result<(), String> {
    let engine = Engine::parse(&engine)?;
    let inner = state.inner.clone();
    if inner.downloading.swap(true, Ordering::SeqCst) {
        return Err("语音模型正在下载中".into());
    }
    let dir = model_dir(&app, engine);
    let app2 = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        match engine {
            Engine::Melo => {
                let archive_tmp = dir.join("melo.tar.bz2.part");
                download_github(&app2, MELO_PATH, &archive_tmp, "语音模型 (159MB)", MELO_MIN_BYTES)?;
                emit_progress(&app2, "extract", "语音模型", 0, 0);
                extract_archive(&archive_tmp, &dir)?;
                let _ = fs::remove_file(&archive_tmp);
            }
            Engine::Male => {
                let archive_tmp = dir.join("aishell3.tar.bz2.part");
                download_github(&app2, AISHELL3_PATH, &archive_tmp, "男声模型 (32MB)", AISHELL3_MIN_BYTES)?;
                emit_progress(&app2, "extract", "男声模型", 0, 0);
                extract_archive(&archive_tmp, &dir)?;
                let _ = fs::remove_file(&archive_tmp);
            }
            Engine::Fast => {
                let archive_tmp = dir.join("matcha.tar.bz2.part");
                download_github(&app2, MATCHA_PATH, &archive_tmp, "语音模型 (72MB)", MATCHA_MIN_BYTES)?;
                emit_progress(&app2, "extract", "语音模型", 0, 0);
                extract_archive(&archive_tmp, &dir)?;
                let _ = fs::remove_file(&archive_tmp);
                let vocoder_tmp = dir.join("hifigan_v2.onnx.part");
                download_github(&app2, HIFIGAN_PATH, &vocoder_tmp, "声码器 (4MB)", HIFIGAN_MIN_BYTES)?;
                fs::rename(&vocoder_tmp, dir.join("hifigan_v2.onnx")).map_err(|e| e.to_string())?;
            }
            Engine::Clone => {
                let archive_tmp = dir.join("zipvoice.tar.bz2.part");
                download_github(&app2, ZIP_PATH, &archive_tmp, "语音模型 (109MB)", ZIP_MIN_BYTES)?;
                emit_progress(&app2, "extract", "语音模型", 0, 0);
                extract_archive(&archive_tmp, &dir)?;
                let _ = fs::remove_file(&archive_tmp);
                let vocos_tmp = dir.join("vocos_24khz.onnx.part");
                download_github(&app2, VOCOS_PATH, &vocos_tmp, "声码器 (54MB)", VOCOS_MIN_BYTES)?;
                fs::rename(&vocos_tmp, dir.join("vocos_24khz.onnx")).map_err(|e| e.to_string())?;
            }
        }
        if !is_installed(&dir, engine) {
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
pub async fn tts_remove_model(
    app: AppHandle,
    state: tauri::State<'_, TtsState>,
    engine: String,
) -> Result<(), String> {
    let engine = Engine::parse(&engine)?;
    let inner = state.inner.clone();
    let dir = model_dir(&app, engine);
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        {
            let mut g = inner.model.lock().map_err(|_| "状态锁失败".to_string())?;
            if g.as_ref().map(|(e, _)| *e == engine).unwrap_or(false) {
                *g = None;
            }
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
    engine: String,
) -> Result<tauri::ipc::Response, String> {
    let engine = Engine::parse(&engine)?;
    let inner = state.inner.clone();
    let dir = model_dir(&app, engine);
    let text = sanitize_for_tts(&text);
    if text.is_empty() {
        return Err("空文本".into());
    }
    let bytes = tauri::async_runtime::spawn_blocking(move || -> Result<Vec<u8>, String> {
        if !is_installed(&dir, engine) {
            return Err("语音模型尚未下载".into());
        }
        let mut guard = inner.model.lock().map_err(|_| "语音引擎锁失败".to_string())?;
        if guard.as_ref().map(|(e, _)| *e != engine).unwrap_or(true) {
            let tts = create_tts(&dir, engine).ok_or_else(|| "初始化语音模型失败".to_string())?;
            *guard = Some((engine, tts));
        }
        let tts = &guard.as_ref().unwrap().1;
        let gcfg = match engine {
            Engine::Melo => GenerationConfig {
                speed: 1.0,
                silence_scale: 0.2,
                ..Default::default()
            },
            Engine::Male => GenerationConfig {
                sid: AISHELL3_MALE_SID,
                speed: 1.0,
                silence_scale: 0.2,
                ..Default::default()
            },
            Engine::Fast => GenerationConfig {
                speed: 1.0,
                silence_scale: 0.2,
                ..Default::default()
            },
            Engine::Clone => {
                let (ref_samples, ref_sr, ref_text) = ref_voice();
                GenerationConfig {
                    reference_audio: Some(ref_samples.clone()),
                    reference_sample_rate: *ref_sr,
                    reference_text: Some(ref_text.clone()),
                    num_steps: 4,
                    speed: 1.0,
                    silence_scale: 0.2,
                    ..Default::default()
                }
            }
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
        let tts = create_tts(Path::new(&dir), Engine::Clone).expect("create tts");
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
