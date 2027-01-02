use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use anyhow::{bail, Context, Result};
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::sync::mpsc;

use crate::voice::domain::live::{ends, Role, VERSION};

const ABANDONED: Duration = Duration::from_secs(20);
const IDLE: Duration = Duration::from_secs(15 * 60);
const LOOK: Duration = Duration::from_secs(5);

pub type Direct = mpsc::UnboundedSender<String>;

pub fn folder() -> PathBuf {
    std::env::var_os("YARD_VOICE_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::var_os("HOME").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("/")).join(".local/share/crew/voice"))
}

pub fn installed() -> bool {
    std::fs::read_to_string(folder().join("ready")).is_ok_and(|v| v.trim() == VERSION)
}

struct Heard {
    direct: Direct,
    at: Instant,
}

struct Running {
    generation: u64,
    lines: mpsc::UnboundedSender<String>,
    heard: HashMap<String, Heard>,
    used: Instant,
}

pub struct Helper {
    role: Role,
    running: Mutex<(u64, Option<Running>)>,
}

impl Helper {
    pub const fn new(role: Role) -> Self {
        Self { role, running: Mutex::new((0, None)) }
    }

    pub fn warm(&'static self, command: impl FnOnce() -> Result<Command>) -> Result<()> {
        let mut slot = self.running.lock().unwrap();
        if let Some(running) = slot.1.as_mut() {
            running.used = Instant::now();
            return Ok(());
        }
        let mut command = command()?;
        command.args(["voice", self.role.mode()]).arg(folder());
        let mut child = command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .spawn()
            .context("could not start the voice engine")?;
        let (mut stdin, stdout) = (child.stdin.take().context("no voice input")?, child.stdout.take().context("no voice output")?);
        let (lines, mut queued) = mpsc::unbounded_channel::<String>();
        slot.0 += 1;
        let generation = slot.0;
        slot.1 = Some(Running { generation, lines, heard: HashMap::new(), used: Instant::now() });
        drop(slot);
        tokio::spawn(async move {
            while let Some(line) = queued.recv().await {
                if stdin.write_all(line.as_bytes()).await.is_err() || stdin.write_all(b"\n").await.is_err() {
                    break;
                }
            }
        });
        tokio::spawn(async move {
            let mut out = BufReader::new(stdout).lines();
            let mut look = tokio::time::interval(LOOK);
            loop {
                tokio::select! {
                    line = out.next_line() => match line {
                        Ok(Some(line)) => self.said(generation, &line),
                        _ => break,
                    },
                    _ = look.tick() => if self.tidy(generation) { break },
                }
            }
            let _ = child.start_kill();
            let _ = child.wait().await;
            self.ended(generation);
        });
        Ok(())
    }

    pub fn begin(&self, id: &str, line: &Value, direct: &Direct) -> Result<()> {
        let mut slot = self.running.lock().unwrap();
        let running = slot.1.as_mut().context("the voice engine is not running")?;
        if running.heard.contains_key(id) {
            bail!("that is already being heard");
        }
        running.used = Instant::now();
        running.heard.insert(id.to_string(), Heard { direct: direct.clone(), at: Instant::now() });
        let _ = running.lines.send(line.to_string());
        Ok(())
    }

    pub fn carry(&self, id: &str, line: &Value, forget: bool) {
        let mut slot = self.running.lock().unwrap();
        let Some(running) = slot.1.as_mut() else { return };
        let Some(heard) = running.heard.get_mut(id) else { return };
        heard.at = Instant::now();
        running.used = Instant::now();
        let _ = running.lines.send(line.to_string());
        if forget {
            running.heard.remove(id);
        }
    }

    fn said(&self, generation: u64, line: &str) {
        let Ok(mut said) = serde_json::from_str::<Value>(line) else { return };
        let mut slot = self.running.lock().unwrap();
        let Some(running) = slot.1.as_mut().filter(|r| r.generation == generation) else { return };
        let Some(id) = said["id"].as_str().map(str::to_string) else { return };
        let Some(heard) = running.heard.get_mut(&id) else { return };
        running.used = Instant::now();
        let over = ends(said["kind"].as_str().unwrap_or(""));
        said["op"] = json!(self.role.reply());
        let gone = heard.direct.send(said.to_string()).is_err();
        if over || gone {
            running.heard.remove(&id);
        }
        if gone && !over {
            let _ = running.lines.send(json!({ "op": "cancel", "id": id }).to_string());
        }
    }

    fn tidy(&self, generation: u64) -> bool {
        let mut slot = self.running.lock().unwrap();
        let Some(running) = slot.1.as_mut().filter(|r| r.generation == generation) else { return true };
        let listens = self.role == Role::Listen;
        let left: Vec<String> =
            running.heard.iter().filter(|(_, h)| h.direct.is_closed() || (listens && h.at.elapsed() > ABANDONED)).map(|(id, _)| id.clone()).collect();
        for id in left {
            running.heard.remove(&id);
            let _ = running.lines.send(json!({ "op": "cancel", "id": id }).to_string());
        }
        let idle = running.heard.is_empty() && running.used.elapsed() > IDLE;
        if idle {
            slot.1 = None;
        }
        idle
    }

    fn ended(&self, generation: u64) {
        let mut slot = self.running.lock().unwrap();
        if slot.1.as_ref().is_none_or(|r| r.generation != generation) {
            return;
        }
        self.tell_all(slot.1.take());
    }

    pub fn stop(&self) {
        let running = self.running.lock().unwrap().1.take();
        self.tell_all(running);
    }

    fn tell_all(&self, running: Option<Running>) {
        for (id, heard) in running.into_iter().flat_map(|r| r.heard) {
            let _ =
                heard.direct.send(json!({ "op": self.role.reply(), "id": id, "kind": "error", "message": "The voice engine stopped. Try again." }).to_string());
        }
    }
}

#[derive(Debug, Default, Clone)]
struct Install {
    running: bool,
    received: u64,
    total: u64,
    error: Option<String>,
}

fn installing() -> &'static Arc<Mutex<Install>> {
    static STATE: std::sync::OnceLock<Arc<Mutex<Install>>> = std::sync::OnceLock::new();
    STATE.get_or_init(Default::default)
}

pub fn progress() -> (Option<Value>, Option<String>) {
    let state = installing().lock().unwrap().clone();
    (state.running.then(|| json!({ "received": state.received, "total": state.total })), state.error)
}

pub fn install(mut command: Command, accepted: impl FnOnce()) -> Result<()> {
    {
        let mut state = installing().lock().unwrap();
        if state.running {
            bail!("Live voice is still downloading.");
        }
        *state = Install { running: true, ..Install::default() };
    }
    accepted();
    let spawned = command.args(["voice", "install"]).arg(folder()).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).kill_on_drop(true).spawn();
    let mut child = match spawned {
        Ok(child) => child,
        Err(e) => {
            *installing().lock().unwrap() = Install { error: Some(format!("could not start the download: {e}")), ..Install::default() };
            return Ok(());
        }
    };
    tokio::spawn(async move {
        let mut error = None;
        if let Some(out) = child.stdout.take() {
            let mut lines = BufReader::new(out).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let said: Value = serde_json::from_str(&line).unwrap_or(Value::Null);
                match said["kind"].as_str() {
                    Some("progress") => {
                        let mut state = installing().lock().unwrap();
                        state.received = said["received"].as_u64().unwrap_or(0);
                        state.total = said["total"].as_u64().unwrap_or(0);
                    }
                    Some("error") => error = said["message"].as_str().map(str::to_string),
                    _ => {}
                }
            }
        }
        let finished = child.wait().await.is_ok_and(|status| status.success());
        if error.is_none() && !(finished && installed()) {
            error = Some("the download stopped before it finished".into());
        }
        *installing().lock().unwrap() = Install { error, ..Install::default() };
    });
    Ok(())
}
