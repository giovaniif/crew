//! Speech to text for dictation and voice mode, on this host.
//!
//! The page records the microphone itself and sends each spoken stretch here
//! (`voice.transcribe`), so voice works wherever the page can record: the Mac
//! app's window, Safari and Chrome alike. The browsers' own recognition is
//! not used: the Mac app's web view has none, and Chrome's ends every few
//! seconds when it cannot reach Google, which read as "keeps stopping".
//!
//! The audio goes through `ffmpeg` (whatever the browser recorded, to 16 kHz
//! mono WAV) and `whisper-cli` from whisper.cpp, with a local model: nothing
//! leaves the host and no account is needed. `scripts/install-whisper.sh`
//! puts both under `~/.local/share/crew/whisper`, where this looks first.

use std::{
    path::{Path, PathBuf},
    process::Stdio,
    sync::OnceLock,
    time::Duration,
};

use anyhow::{bail, Context, Result};
use base64::Engine as _;
use serde_json::{json, Value};
use tokio::{process::Command, sync::Semaphore};

/// Largest recording accepted: a stretch of speech is seconds long, and the
/// page cuts a long one at `MAX_SEGMENT_MS` (useVoice), so this is generous.
pub const MAX_BYTES: usize = 8 * 1024 * 1024;
/// A transcription that takes longer than this is given up.
const TIMEOUT: Duration = Duration::from_secs(90);
/// whisper.cpp sizes its encoder to the audio: 50 frames a second, rounded
/// up, with room so the end of a short clip is not cut (a context barely
/// longer than the audio makes whisper repeat itself).
const FRAMES_PER_SECOND: f64 = 50.0;
const MIN_AUDIO_CTX: u32 = 384;
const MAX_AUDIO_CTX: u32 = 1500;

/// Why there is nothing to transcribe with here. The page tries another host
/// when it sees this code.
pub const NO_TRANSCRIBER: &str = "no-transcriber";

fn home() -> PathBuf {
    std::env::var_os("HOME").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("/"))
}

fn whisper_dir() -> PathBuf {
    std::env::var_os("YARD_WHISPER_DIR").map(PathBuf::from).unwrap_or_else(|| home().join(".local/share/crew/whisper"))
}

/// `whisper-cli`: `YARD_WHISPER`, else the installed one, else `PATH`.
fn whisper_bin() -> Option<PathBuf> {
    if let Some(p) = std::env::var_os("YARD_WHISPER").map(PathBuf::from) {
        return p.is_file().then_some(p);
    }
    let installed = whisper_dir().join("whisper-cli");
    if installed.is_file() {
        return Some(installed);
    }
    which("whisper-cli")
}

/// The model: `YARD_WHISPER_MODEL`, else the installed small model, then
/// the base one, then any other model in the folder.
fn model() -> Option<PathBuf> {
    if let Some(p) = std::env::var_os("YARD_WHISPER_MODEL").map(PathBuf::from) {
        return p.is_file().then_some(p);
    }
    let dir = whisper_dir().join("models");
    let preferred = ["ggml-small-q5_1.bin", "ggml-small.bin", "ggml-base-q5_1.bin", "ggml-base.bin"].iter().map(|name| dir.join(name)).find(|p| p.is_file());
    preferred.or_else(|| {
        let mut any: Vec<PathBuf> = std::fs::read_dir(&dir).ok()?.flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "bin") && p.is_file()).collect();
        any.sort();
        any.into_iter().next()
    })
}

fn ffmpeg() -> Option<PathBuf> {
    if let Some(p) = std::env::var_os("YARD_FFMPEG").map(PathBuf::from) {
        return p.is_file().then_some(p);
    }
    which("ffmpeg")
}

fn which(name: &str) -> Option<PathBuf> {
    std::env::var_os("PATH")?.to_str()?.split(':').map(|d| Path::new(d).join(name)).find(|p| p.is_file())
}

/// The spoken language whisper is told, or `auto` to detect it. Detecting
/// runs the encoder twice, which doubles the wait on a busy host, so it is
/// opt-in: `YARD_VOICE_LANGUAGE=auto` (or `pt`, `es`, …).
fn language() -> String {
    std::env::var("YARD_VOICE_LANGUAGE").ok().map(|l| l.trim().to_lowercase()).filter(|l| !l.is_empty()).unwrap_or_else(|| "en".into())
}

fn threads() -> usize {
    let cores = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4);
    std::env::var("YARD_WHISPER_THREADS").ok().and_then(|t| t.parse().ok()).unwrap_or_else(|| cores.clamp(1, 16))
}

/// Two transcriptions at a time: each already uses most of the cores.
fn slots() -> &'static Semaphore {
    static SLOTS: OnceLock<Semaphore> = OnceLock::new();
    SLOTS.get_or_init(|| Semaphore::new(2))
}

/// What the page is told about voice on this host: whether it can
/// transcribe, and with what.
pub fn status() -> Value {
    match (whisper_bin(), model(), ffmpeg()) {
        (Some(_), Some(m), Some(_)) => json!({ "available": true, "model": m.file_name().and_then(|n| n.to_str()), "language": language() }),
        (bin, m, ff) => json!({ "available": false, "missing": missing(bin.is_none(), m.is_none(), ff.is_none()) }),
    }
}

fn missing(bin: bool, model: bool, ffmpeg: bool) -> Vec<&'static str> {
    [(bin, "whisper-cli"), (model, "a whisper model"), (ffmpeg, "ffmpeg")].into_iter().filter(|(gone, _)| *gone).map(|(_, what)| what).collect()
}

/// `voice.transcribe { data (base64), mime, ref }` → `voice.text { text }`
/// or `{ error, code? }`, always with the client's `ref`. Runs on its own
/// task: a transcription takes seconds and must not hold up other ops.
pub fn handle(msg: &Value, reply: impl FnOnce(Value) + Send + 'static) {
    let data = msg["data"].as_str().unwrap_or("").to_string();
    let r = msg["ref"].clone();
    tokio::spawn(async move {
        let mut out = match transcribe_base64(&data).await {
            Ok(text) => json!({ "op": "voice.text", "text": text }),
            Err(e) => {
                let error = format!("{e:#}");
                let mut out = json!({ "op": "voice.text", "error": error });
                if error.starts_with("This host has no speech-to-text") {
                    out["code"] = json!(NO_TRANSCRIBER);
                }
                out
            }
        };
        out["ref"] = r;
        reply(out);
    });
}

async fn transcribe_base64(data: &str) -> Result<String> {
    if data.is_empty() {
        bail!("No audio was sent.");
    }
    if data.len() > MAX_BYTES * 4 / 3 + 4 {
        bail!("That recording is too long to transcribe.");
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(data).context("the audio is not valid base64")?;
    transcribe(&bytes).await
}

/// The words in `audio` (any format ffmpeg reads), or "" for silence.
pub async fn transcribe(audio: &[u8]) -> Result<String> {
    let (Some(bin), Some(model), Some(ffmpeg)) = (whisper_bin(), model(), ffmpeg()) else {
        let s = status();
        let gone: Vec<&str> = s["missing"].as_array().into_iter().flatten().filter_map(Value::as_str).collect();
        bail!("This host has no speech-to-text ({} missing). Run scripts/install-whisper.sh on it.", gone.join(", "));
    };
    let _slot = slots().acquire().await.context("voice is shutting down")?;
    let dir = Scratch::new().context("no temporary folder for the audio")?;
    let input = dir.0.join("in");
    let wav = dir.0.join("in.wav");
    tokio::fs::write(&input, audio).await.context("could not keep the audio")?;

    let convert = Command::new(&ffmpeg)
        .args(["-nostdin", "-loglevel", "error", "-y", "-i"])
        .arg(&input)
        .args(["-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le"])
        .arg(&wav)
        .stdin(Stdio::null())
        .output();
    let converted = tokio::time::timeout(TIMEOUT, convert).await.context("converting the audio took too long")?.context("could not run ffmpeg")?;
    if !converted.status.success() {
        bail!("The recording could not be read ({}).", String::from_utf8_lossy(&converted.stderr).trim());
    }
    let seconds = wav_seconds(&wav).await.unwrap_or(30.0);
    if seconds < 0.2 {
        return Ok(String::new());
    }

    let run = Command::new(&bin)
        .arg("-m")
        .arg(&model)
        .arg("-f")
        .arg(&wav)
        .args(["-nt", "-np", "-fa", "-sns"])
        .args(["-l", &language()])
        .args(["-t", &threads().to_string()])
        .args(["-ac", &audio_ctx(seconds).to_string()])
        .stdin(Stdio::null())
        .kill_on_drop(true)
        .output();
    let out = tokio::time::timeout(TIMEOUT, run).await.context("transcribing took too long")?.context("could not run whisper-cli")?;
    if !out.status.success() {
        bail!("Transcription failed ({}).", String::from_utf8_lossy(&out.stderr).lines().last().unwrap_or("").trim());
    }
    Ok(clean(&String::from_utf8_lossy(&out.stdout)))
}

/// A folder for one transcription's files, gone when it is dropped.
struct Scratch(PathBuf);

impl Scratch {
    fn new() -> std::io::Result<Self> {
        static N: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let n = N.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("yard-voice-{}-{n}", std::process::id()));
        std::fs::create_dir_all(&dir)?;
        Ok(Self(dir))
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// The encoder context for a clip this long (see `FRAMES_PER_SECOND`).
pub fn audio_ctx(seconds: f64) -> u32 {
    let frames = (seconds * FRAMES_PER_SECOND).ceil() as u32 + 128;
    frames.div_ceil(64).saturating_mul(64).clamp(MIN_AUDIO_CTX, MAX_AUDIO_CTX)
}

/// A 16-bit mono 16 kHz WAV's length, from its size.
async fn wav_seconds(wav: &Path) -> Option<f64> {
    let len = tokio::fs::metadata(wav).await.ok()?.len();
    Some(len.saturating_sub(44) as f64 / (16_000.0 * 2.0))
}

/// whisper's text as words for the box: lines joined, markers for sounds and
/// silence dropped (`[BLANK_AUDIO]`, `(music)`), and the stock phrases it
/// invents for near silence dropped when they are all there is.
pub fn clean(raw: &str) -> String {
    let mut text = raw.lines().map(str::trim).filter(|l| !l.is_empty()).collect::<Vec<_>>().join(" ");
    for (open, close) in [('[', ']'), ('(', ')'), ('*', '*')] {
        while let Some(start) = text.find(open) {
            let Some(len) = text[start + open.len_utf8()..].find(close) else { break };
            text.replace_range(start..start + open.len_utf8() + len + close.len_utf8(), " ");
        }
    }
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let bare = text.trim_matches(|c: char| !c.is_alphanumeric()).to_lowercase();
    const INVENTED: [&str; 6] = ["thank you", "thanks for watching", "thank you for watching", "you", "bye", "obrigado"];
    if INVENTED.contains(&bare.as_str()) {
        return String::new();
    }
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_context_fits_the_clip_with_room_and_stays_in_whispers_range() {
        assert_eq!(audio_ctx(0.5), 384);
        assert_eq!(audio_ctx(3.0), 384);
        assert_eq!(audio_ctx(10.0), 640);
        assert_eq!(audio_ctx(29.0), 1500);
        assert_eq!(audio_ctx(120.0), 1500);
    }

    #[test]
    fn markers_and_invented_phrases_are_not_words() {
        assert_eq!(clean(" [BLANK_AUDIO]\n"), "");
        assert_eq!(clean(" Thank you.\n"), "");
        assert_eq!(clean("(music) And so, my fellow Americans\n ask not\n"), "And so, my fellow Americans ask not");
        assert_eq!(clean("Fix the build, thank you."), "Fix the build, thank you.");
    }

    /// Runs only where whisper is installed (not on CI): a known recording
    /// in, its words out.
    #[tokio::test]
    async fn a_recording_comes_back_as_its_words_where_whisper_is_installed() {
        let Ok(sample) = std::env::var("YARD_TEST_VOICE_SAMPLE") else { return };
        if !status()["available"].as_bool().unwrap_or(false) {
            return;
        }
        let audio = std::fs::read(sample).unwrap();
        let text = transcribe(&audio).await.unwrap().to_lowercase();
        assert!(text.contains("fellow americans"), "{text}");
    }

    #[test]
    fn a_host_without_whisper_says_what_is_missing() {
        assert_eq!(missing(true, false, true), vec!["whisper-cli", "ffmpeg"]);
        assert!(missing(false, false, false).is_empty());
    }
}
