use std::sync::atomic::Ordering;
use std::sync::Arc;

use anyhow::{bail, Result};
use serde_json::{json, Value};

use crate::app::App;
use crate::computer::infra::desktop::missing;
use crate::computer::infra::programs;

pub fn status() -> Value {
    json!({ "missing": missing(), "system": std::env::consts::OS })
}

pub fn begin_install(app: &App) -> Result<()> {
    if std::env::consts::OS != "linux" {
        bail!("The computer needs a Linux machine");
    }
    if app.computer.installing.swap(true, Ordering::SeqCst) {
        bail!("The computer is already being set up");
    }
    Ok(())
}

pub async fn install(app: &Arc<App>) {
    let done = programs::install(|line| app.broadcast(json!({ "op": "computer.install", "line": line }))).await;
    if let Err(e) = &done {
        app.broadcast(json!({ "op": "computer.install", "line": format!("@@fail {e:#}") }));
    }
    app.computer.installing.store(false, Ordering::SeqCst);
    app.broadcast(json!({ "op": "computer.install", "done": true, "ok": done.unwrap_or(false) && missing().is_empty() }));
}
