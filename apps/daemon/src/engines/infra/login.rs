use std::collections::{HashMap, HashSet};
use std::io::Write;
use std::sync::Mutex;

use portable_pty::ChildKiller;
use serde_json::Value;
use tokio::process::Command;

pub struct ClaudeLogin {
    pub(in crate::engines) id: u64,
    pub(in crate::engines) writer: Box<dyn Write + Send>,
    pub(in crate::engines) killer: Box<dyn ChildKiller + Send + Sync>,
    pub(in crate::engines) timed_out: bool,
}

pub struct PendingGitHub {
    pub(in crate::engines) id: u64,
    pub(in crate::engines) _stop: tokio::sync::oneshot::Sender<()>,
}

#[derive(Default)]
pub(in crate::engines) struct Told {
    pub engines: Option<Value>,
    pub github: Option<Value>,
    pub gathering: usize,
}

impl Told {
    pub fn message(&self) -> Option<Value> {
        let mut message = self.engines.clone()?;
        if let Some(github) = &self.github {
            message["github"] = github.clone();
        }
        Some(message)
    }
}

#[derive(Default)]
pub struct Logins {
    pub(in crate::engines) claude: Mutex<HashMap<String, ClaudeLogin>>,
    pub(in crate::engines) codex: Mutex<HashMap<String, String>>,
    pub opencode: crate::engines::infra::opencode::Logins,
    pub grok: crate::engines::infra::grok::Logins,
    signing_out: Mutex<HashSet<(String, String)>>,
    pub(in crate::engines) github: Mutex<Option<PendingGitHub>>,
    pub(in crate::engines) told: Mutex<Told>,
    pub(in crate::engines) github_wanted: std::sync::atomic::AtomicBool,
    pub(in crate::engines) github_checking: tokio::sync::Mutex<()>,
    pub next: std::sync::atomic::AtomicU64,
}

pub(in crate::engines) struct SigningOut<'a> {
    logins: &'a Logins,
    login: (String, String),
}

impl Drop for SigningOut<'_> {
    fn drop(&mut self) {
        self.logins.signing_out.lock().unwrap().remove(&self.login);
    }
}

impl Logins {
    pub(in crate::engines) fn hold_for_sign_out(&self, engine: &str, account: &str) -> Option<SigningOut<'_>> {
        let login = (engine.to_string(), account.to_string());
        self.signing_out.lock().unwrap().insert(login.clone()).then_some(SigningOut { logins: self, login })
    }

    pub fn is_signing_out(&self, engine: &str, account: &str) -> bool {
        self.signing_out.lock().unwrap().contains(&(engine.to_string(), account.to_string()))
    }
}

pub fn strip_claude_env_tokio(cmd: &mut Command) {
    for (key, _) in std::env::vars() {
        if key == "CLAUDECODE" || key.starts_with("CLAUDE_CODE_") || key.starts_with("CLAUDE_AGENT_SDK") {
            cmd.env_remove(key);
        }
    }
}
