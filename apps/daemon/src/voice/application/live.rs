use std::sync::Arc;

use anyhow::{bail, Result};
use serde_json::{json, Value};
use tokio::process::Command;

use crate::app::App;
use crate::voice::domain::live::{ask, Ask, Role, LANGUAGES, SIZE_MB};
use crate::voice::infra::live::{self, Direct, Helper};

static LISTENER: Helper = Helper::new(Role::Listen);
static SPEAKER: Helper = Helper::new(Role::Speak);

fn helper(role: Role) -> &'static Helper {
    match role {
        Role::Listen => &LISTENER,
        Role::Speak => &SPEAKER,
    }
}

fn command(app: &App) -> Result<Command> {
    match std::env::var_os("YARD_VOICE_ENGINE").filter(|s| !s.is_empty()) {
        Some(binary) => Ok(Command::new(binary)),
        None => crate::engines::claude::sidecar_command(app),
    }
}

fn warm(app: &App, role: Role) -> Result<()> {
    if !live::installed() {
        bail!("This host has no live voice yet. Download it in Settings, Voice.");
    }
    helper(role).warm(|| command(app))
}

pub fn handle(app: &Arc<App>, direct: &Direct, msg: &Value) -> bool {
    let Some(asked) = ask(msg) else { return false };
    match asked {
        Ask::Warm(roles) => {
            if live::installed() {
                for role in roles {
                    let _ = warm(app, role);
                }
            }
        }
        Ask::Begin { role, id, line } => {
            if let Err(e) = warm(app, role).and_then(|()| helper(role).begin(&id, &line, direct)) {
                let _ = direct.send(json!({ "op": role.reply(), "id": id, "kind": "error", "message": format!("{e:#}") }).to_string());
            }
        }
        Ask::Carry { role, id, line } => helper(role).carry(&id, &line, false),
        Ask::Drop { role, id, line } => helper(role).carry(&id, &line, true),
    }
    true
}

pub fn install(app: &App) -> Result<()> {
    live::install(command(app)?, || {
        LISTENER.stop();
        SPEAKER.stop();
    })
}

pub fn status() -> Value {
    let mut status = crate::voice::infra::voice::status();
    let (download, error) = live::progress();
    let mut shown = json!({ "installed": live::installed(), "languages": LANGUAGES, "sizeMb": SIZE_MB });
    if let Some(download) = download {
        shown["download"] = download;
    }
    if let Some(error) = error {
        shown["error"] = json!(error);
    }
    status["live"] = shown;
    status
}
