use std::sync::Arc;
use std::time::Duration;

use anyhow::{bail, Context, Result};
use serde_json::{json, Value};
use tokio::sync::broadcast;

use crate::app::{App, Backend, Session};
use crate::platform::clock::now_ms;
use crate::sessions::Meta;
use crate::shared::private_ids::{internal, PREFIX};

pub struct Private {
    pub events: broadcast::Sender<(String, Value)>,
}

impl Default for Private {
    fn default() -> Self {
        Private { events: broadcast::channel(512).0 }
    }
}

pub fn restricted(app: &App, sid: &str) -> bool {
    internal(sid) && app.meta(sid).is_some_and(|m| m.permission == "plan")
}

fn light(models: &Value) -> Vec<(&'static str, String)> {
    let codex = std::env::var("YARD_NAMING_CODEX_MODEL").unwrap_or_else(|_| "gpt-5.6-luna".into());
    let claude = std::env::var("YARD_NAMING_CLAUDE_MODEL").unwrap_or_else(|_| "claude-haiku-5-5".into());
    let listed = |engine: &str, id: &str| models[engine].as_array().is_some_and(|l| l.iter().any(|m| m["id"] == id));
    [("codex", codex), ("claude", claude)].into_iter().filter(|(engine, id)| listed(engine, id)).collect()
}

pub fn has_light(app: &App) -> bool {
    !light(&app.models.lock().unwrap()).is_empty()
}

pub async fn ask_light<T>(app: &Arc<App>, purpose: &str, input: &str, limit: Duration, read: impl Fn(&str) -> Option<T>) -> Result<T> {
    let order = light(&app.models.lock().unwrap());
    let mut errors = Vec::new();
    for (engine, model) in order {
        match ask(app, purpose, engine, &model, "low", input, limit).await.and_then(|raw| read(&raw).context("the answer could not be used")) {
            Ok(found) => return Ok(found),
            Err(e) => errors.push(format!("{engine} {model}: {e:#}")),
        }
    }
    if errors.is_empty() {
        bail!("neither the Codex nor the Claude light model is available");
    }
    bail!(errors.join("; "))
}

pub async fn ask(app: &Arc<App>, purpose: &str, engine: &str, model: &str, effort: &str, input: &str, limit: Duration) -> Result<String> {
    let id = app.id(&format!("{PREFIX}{purpose}-"));
    let cwd = crate::platform::paths::data_dir().join(purpose).join("work");
    std::fs::create_dir_all(&cwd)?;
    let meta: Meta = serde_json::from_value(json!({
        "id": id, "title": purpose, "engine": engine, "model": model, "effort": effort,
        "cwd": cwd, "status": "running", "host": "local", "branch": null, "repo": null,
        "permission": "plan", "createdAt": now_ms(), "updatedAt": now_ms(),
    }))?;
    app.sessions.lock().unwrap().insert(
        id.clone(),
        Session { stop_requested: false, meta, events: vec![], backend: Backend::Pending, engine_ref: None, active_at: now_ms(), event_at: now_ms() },
    );
    let mut events = app.private.events.subscribe();
    let answer = async {
        if engine == "codex" {
            crate::engines::application::codex::create(app, &id).await?;
            crate::engines::application::codex::send(app, &id, input, &[]).await?;
        } else {
            crate::engines::application::claude::create(app, &id).await?;
            crate::engines::application::claude::send(app, &id, input, &[]).await?;
        }
        let mut text = String::new();
        loop {
            let (sid, event) = events.recv().await.context("lost the engine's events")?;
            if sid != id {
                continue;
            }
            match event["type"].as_str().unwrap_or("") {
                "assistant_message" => text = event["text"].as_str().unwrap_or("").to_string(),
                "error" => bail!("{}", event["message"].as_str().unwrap_or("the engine failed")),
                "turn_completed" if event["status"] == "completed" => return Ok(text),
                "turn_completed" => bail!("the turn did not complete"),
                "approval_request" => bail!("the model asked to use a tool"),
                _ => {}
            }
        }
    };
    let result = tokio::time::timeout(limit, answer).await.unwrap_or_else(|_| Err(anyhow::anyhow!("no answer in time")));
    let _ = tokio::time::timeout(Duration::from_secs(6), crate::engines::application::codex::forget(app, &id)).await;
    crate::engines::application::claude::kill(app, &id);
    app.sessions.lock().unwrap().remove(&id);
    app.guard.forget(&id);
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn luna_comes_first_then_haiku_when_listed() {
        let both = json!({ "codex": [{ "id": "gpt-5.6-luna" }], "claude": [{ "id": "claude-opus-5-5" }, { "id": "claude-haiku-5-5" }] });
        assert_eq!(light(&both), vec![("codex", "gpt-5.6-luna".to_string()), ("claude", "claude-haiku-5-5".to_string())]);
        let no_codex = json!({ "codex": [], "claude": [{ "id": "claude-haiku-5-5" }] });
        assert_eq!(light(&no_codex), vec![("claude", "claude-haiku-5-5".to_string())]);
        assert!(light(&Value::Null).is_empty());
    }
}
