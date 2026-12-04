//! What sessions wait on the owner for, and making sure he hears about it.
//!
//! A turn that asks (a command or an edit to allow, a question, a Slack
//! guest's access) stops until someone answers, and a mate's alert or Slack
//! thread asks while nobody has its window open: they sat overnight once.
//! So each open `approval_request` is kept on its session's meta
//! (`Meta.waiting`, which every window and a hub's page list), and this loop
//! tells the owner where he will see it: a DM from the waiting mate's own
//! Slack app when it starts, and again, with an OS notification in his open
//! windows, after `FIRST` and then every `EVERY` while it still waits. When it
//! is answered (here, in Slack or anywhere) or its turn ends, the DMs say how.
//! Each host tells about its own sessions only, so a hub never repeats them.
use std::{collections::HashMap, sync::Arc, time::Duration};

use serde_json::{json, Map, Value};

use crate::state::{now_ms, App};

/// The request's fields a waiting entry keeps, for listing it and answering it.
const KEEP: [&str; 5] = ["requestId", "kind", "title", "detail", "questions"];
const TEXT_MAX: usize = 2_000;

/// Keep `waiting` in step with one event. True when it changed.
pub fn track(waiting: &mut Vec<Value>, event: &Value) -> bool {
    match event["type"].as_str() {
        Some("approval_request") => {
            let Some(id) = event["requestId"].as_str() else { return false };
            if waiting.iter().any(|w| w["requestId"] == id) {
                return false;
            }
            let mut entry = Map::new();
            for key in KEEP {
                let value = match &event[key] {
                    Value::String(text) => json!(clip(text)),
                    Value::Null => continue,
                    other => other.clone(),
                };
                entry.insert(key.into(), value);
            }
            entry.insert("at".into(), json!(event["at"].as_u64().unwrap_or_else(now_ms)));
            waiting.push(Value::Object(entry));
            true
        }
        Some("approval_resolved") => {
            let before = waiting.len();
            waiting.retain(|w| w["requestId"] != event["requestId"]);
            before != waiting.len()
        }
        // A turn's requests end with it: Stop, a failure, or the next turn.
        Some("turn_completed") | Some("turn_started") => {
            let had = !waiting.is_empty();
            waiting.clear();
            had
        }
        _ => false,
    }
}

/// The waiting list of a session read back at startup: kept as it was while
/// the session still waits; worked out from its log for one saved by a yardd
/// that did not keep it; empty once it no longer waits.
pub fn rebuild(status: &str, kept: Vec<Value>, events: &[Value]) -> Vec<Value> {
    if status != "needs_approval" {
        return Vec::new();
    }
    if !kept.is_empty() {
        return kept;
    }
    let start = events.iter().rposition(|e| e["type"] == "turn_started").unwrap_or(0);
    let mut waiting = Vec::new();
    for event in &events[start..] {
        track(&mut waiting, event);
    }
    waiting
}

fn clip(text: &str) -> String {
    if text.chars().count() <= TEXT_MAX {
        return text.to_string();
    }
    format!("{}…", text.chars().take(TEXT_MAX).collect::<String>())
}

fn secs(var: &str, default: u64) -> u64 {
    std::env::var(var).ok().and_then(|v| v.trim().parse().ok()).unwrap_or(default)
}

/// Where Crew's page is served, for links back to it: the first https
/// origin in `YARD_ALLOW_ORIGIN` (the address he opens), else none.
pub fn crew_link() -> Option<String> {
    crate::ws::allowed_origins().into_iter().find(|o| o.starts_with("https://")).map(|o| format!("{o}/#/approvals"))
}

/// One waiting request, as the loop and the Slack DM see it.
pub struct Wait {
    pub sid: String,
    pub agent: Option<String>,
    /// The mate's name, else the session's title.
    pub who: String,
    pub place: Option<String>,
    pub place_label: String,
    pub answering: Vec<Value>,
    pub entry: Value,
}

/// What was told about a request, so its DMs can say how it ended.
struct Told {
    agent: Option<String>,
    dms: Vec<Value>,
}

pub async fn run(app: Arc<App>) {
    let tick = Duration::from_millis(secs("YARD_APPROVAL_TICK_MS", 5_000).max(50));
    let first = secs("YARD_APPROVAL_REMIND_FIRST_SECS", 15 * 60) * 1_000;
    let every = secs("YARD_APPROVAL_REMIND_EVERY_SECS", 60 * 60).max(1) * 1_000;
    let mut told: HashMap<(String, String), Told> = HashMap::new();
    loop {
        tokio::time::sleep(tick).await;
        pass(&app, &mut told, first, every).await;
    }
}

fn waits(app: &App) -> Vec<Wait> {
    let map = app.sessions.lock().unwrap();
    let mut out = Vec::new();
    for s in map.values() {
        if crate::private::internal(&s.meta.id) || s.meta.waiting.is_empty() {
            continue;
        }
        let agent = s.meta.agent.clone();
        let who = agent.as_deref().and_then(|a| app.agents.get(a)).map(|a| a.name).unwrap_or_else(|| s.meta.title.clone());
        for entry in &s.meta.waiting {
            out.push(Wait {
                sid: s.meta.id.clone(),
                agent: agent.clone(),
                who: who.clone(),
                place: s.meta.slack_place.clone(),
                place_label: s.meta.title.clone(),
                answering: s.meta.answering.clone(),
                entry: entry.clone(),
            });
        }
    }
    out
}

async fn pass(app: &Arc<App>, told: &mut HashMap<(String, String), Told>, first: u64, every: u64) {
    let now = now_ms();
    let mut seen = Vec::new();
    for wait in waits(app) {
        let Some(id) = wait.entry["requestId"].as_str().map(str::to_string) else { continue };
        let key = (wait.sid.clone(), id.clone());
        seen.push(key.clone());
        let notified = wait.entry["notifiedAt"].as_u64();
        let reminders = wait.entry["reminders"].as_u64().unwrap_or(0);
        let last = wait.entry["remindedAt"].as_u64().or(notified).unwrap_or(0);
        let mut dms: Vec<Value> = wait.entry["dms"].as_array().cloned().unwrap_or_default();
        let change = if notified.is_none() {
            // The first word: his windows already show it as it comes in.
            if let Some(dm) = crate::slack::waits::tell(app, &wait, None).await {
                dms.push(dm);
            }
            Some((json!(now), None))
        } else if now.saturating_sub(last) >= if reminders == 0 { first } else { every } {
            let since = wait.entry["at"].as_u64().unwrap_or(now);
            let ago = ago(now.saturating_sub(since));
            let what = wait.entry["title"].as_str().filter(|t| !t.trim().is_empty()).unwrap_or("an answer");
            let _ = crate::ws::notify(
                app,
                &json!({ "title": format!("{} still needs you", wait.who), "body": format!("{what} · waiting {ago}"), "sessionId": wait.sid }),
            );
            if let Some(dm) = crate::slack::waits::tell(app, &wait, Some(&ago)).await {
                dms.push(dm);
            }
            Some((wait.entry["notifiedAt"].clone(), Some(now)))
        } else {
            None
        };
        if let Some((notified_at, reminded_at)) = change {
            while dms.len() > 6 {
                dms.remove(0);
            }
            let kept = dms.clone();
            app.update_meta(&wait.sid, |m| {
                if let Some(e) = m.waiting.iter_mut().find(|e| e["requestId"] == id.as_str()) {
                    e["notifiedAt"] = notified_at;
                    if let Some(at) = reminded_at {
                        e["remindedAt"] = json!(at);
                        e["reminders"] = json!(reminders + 1);
                    }
                    if !kept.is_empty() {
                        e["dms"] = json!(kept);
                    }
                }
            });
        }
        told.insert(key, Told { agent: wait.agent.clone(), dms });
    }
    let gone: Vec<(String, String)> = told.keys().filter(|k| !seen.contains(k)).cloned().collect();
    for key in gone {
        let Some(t) = told.remove(&key) else { continue };
        if t.dms.is_empty() {
            continue;
        }
        let outcome = outcome(app, &key.0, &key.1);
        crate::slack::waits::settle(app, t.agent.as_deref(), &t.dms, &outcome).await;
    }
}

/// How a request that no longer waits ended, from its session's log.
fn outcome(app: &App, sid: &str, id: &str) -> String {
    let map = app.sessions.lock().unwrap();
    let resolved = map.get(sid).and_then(|s| s.events.iter().rev().find(|e| e["type"] == "approval_resolved" && e["requestId"] == id).cloned());
    match resolved {
        Some(e) if e["answers"].as_object().is_some_and(|a| !a.is_empty()) => "Answered".into(),
        Some(e) => match e["decision"].as_str() {
            Some("allow") => "Allowed once".into(),
            Some("allow_always") => "Always allowed".into(),
            Some("deny") => "Denied".into(),
            _ => "Answered".into(),
        },
        None => "No longer waiting: the turn ended".into(),
    }
}

/// "15 min", "2 h", "1 h 30 min".
pub fn ago(ms: u64) -> String {
    let mins = (ms + 30_000) / 60_000;
    match (mins / 60, mins % 60) {
        (0, 0) => "under a minute".into(),
        (0, m) => format!("{m} min"),
        (h, 0) => format!("{h} h"),
        (h, m) => format!("{h} h {m} min"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_request_waits_until_answered_or_its_turn_ends() {
        let mut w = Vec::new();
        assert!(track(&mut w, &json!({ "type": "approval_request", "requestId": "r1", "kind": "command", "title": "ls", "detail": "", "at": 5 })));
        assert!(!track(&mut w, &json!({ "type": "approval_request", "requestId": "r1", "kind": "command", "title": "ls" })));
        assert!(track(&mut w, &json!({ "type": "approval_request", "requestId": "r2", "kind": "question", "title": "Which?", "questions": [{ "question": "Which?" }] })));
        assert_eq!(w.len(), 2);
        assert_eq!(w[0], json!({ "requestId": "r1", "kind": "command", "title": "ls", "detail": "", "at": 5 }));
        assert_eq!(w[1]["questions"][0]["question"], "Which?");
        assert!(track(&mut w, &json!({ "type": "approval_resolved", "requestId": "r1", "decision": "allow" })));
        assert_eq!(w.len(), 1);
        assert!(!track(&mut w, &json!({ "type": "assistant_message", "text": "hi" })));
        assert!(track(&mut w, &json!({ "type": "turn_completed", "status": "interrupted" })));
        assert!(w.is_empty());
    }

    #[test]
    fn a_long_title_is_clipped() {
        let mut w = Vec::new();
        track(&mut w, &json!({ "type": "approval_request", "requestId": "r", "title": "x".repeat(5_000) }));
        assert_eq!(w[0]["title"].as_str().unwrap().chars().count(), TEXT_MAX + 1);
    }

    #[test]
    fn rebuilt_from_the_log_for_a_session_saved_without_it() {
        let events = vec![
            json!({ "type": "turn_started" }),
            json!({ "type": "approval_request", "requestId": "old" }),
            json!({ "type": "turn_completed", "status": "completed" }),
            json!({ "type": "turn_started" }),
            json!({ "type": "approval_request", "requestId": "a", "title": "aws configure list-profiles", "at": 9 }),
        ];
        let w = rebuild("needs_approval", Vec::new(), &events);
        assert_eq!(w.len(), 1);
        assert_eq!(w[0]["requestId"], "a");
        assert!(rebuild("idle", vec![json!({ "requestId": "a" })], &events).is_empty());
        let kept = vec![json!({ "requestId": "a", "notifiedAt": 1 })];
        assert_eq!(rebuild("needs_approval", kept.clone(), &events), kept);
    }

    #[test]
    fn waits_read_in_minutes_and_hours() {
        assert_eq!(ago(10_000), "under a minute");
        assert_eq!(ago(15 * 60_000), "15 min");
        assert_eq!(ago(60 * 60_000), "1 h");
        assert_eq!(ago(90 * 60_000), "1 h 30 min");
    }
}
