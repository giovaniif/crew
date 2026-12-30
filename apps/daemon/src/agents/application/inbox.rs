use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use anyhow::{bail, Context, Result};
use serde_json::{json, Value};

use crate::agents::application::agents::{call, conversations, host_name};
use crate::agents::application::tasks::{open, New};
use crate::agents::domain::agents::{Agent, LOCAL};
use crate::agents::domain::inbox::{placed, plain, prompt, read, Choice, Ongoing, ONGOING_MAX, ONGOING_MS};
use crate::app::App;
use crate::platform::clock::now_ms;
use crate::sessions::origins::{slack_guest, slack_permission, slack_place};
use crate::sessions::Meta;

const NOTICE_LIMIT: Duration = Duration::from_secs(45);

const PERSON_LIMIT: Duration = Duration::from_secs(12);

#[derive(Default)]
pub struct Lanes(Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>);

impl Lanes {
    async fn enter(&self, key: String) -> tokio::sync::OwnedMutexGuard<()> {
        let lane = {
            let mut lanes = self.0.lock().unwrap();
            lanes.retain(|_, lane| Arc::strong_count(lane) > 1);
            lanes.entry(key).or_default().clone()
        };
        lane.lock_owned().await
    }
}

fn watched(origin: &Value) -> bool {
    origin["watched"] == true
}

fn holder(app: &App, a: &Agent, key: &str) -> Option<Meta> {
    conversations(app, a).into_iter().find(|m| m.holds_place(key))
}

fn channel_of(key: &str) -> &str {
    key.rsplit_once('/').map_or(key, |(channel, _)| channel)
}

pub async fn receive(app: &Arc<App>, a: &Agent, text: &str, origin: &Value) -> Result<String> {
    let key = slack_place(origin).context("missing Slack place")?;
    let lane = if watched(origin) { channel_of(key) } else { key };
    let known = holder(app, a, key).is_some();
    let _turn = if known { None } else { Some(app.agents.lanes.enter(format!("{}/{lane}", a.id)).await) };
    let choice = if known || holder(app, a, key).is_some() { None } else { choose(app, a, text, origin).await };
    let one = app.slack.place_creation.lock().await;
    if let Some(meta) = holder(app, a, key) {
        drop(one);
        crate::sessions::send_message(app, &meta.id, text, &[], Some(origin)).await?;
        return Ok(meta.id);
    }
    if let Some((sid, work, why)) = choice {
        if hold(app, &sid, key) {
            drop(one);
            join(app, &sid, text, origin, work, &why).await?;
            return Ok(sid);
        }
    }
    start(app, a, text, origin)
}

fn start(app: &Arc<App>, a: &Agent, text: &str, origin: &Value) -> Result<String> {
    let title = origin["placeLabel"].as_str().filter(|t| !t.is_empty()).unwrap_or("Slack");
    open(app, a, New { title, text, files: &[], origin: Some(origin), task: Default::default() })
}

fn hold(app: &App, sid: &str, key: &str) -> bool {
    let mut held = false;
    app.update_meta(sid, |m| {
        if !m.archived {
            m.more_places.push(key.to_string());
            held = true;
        }
    });
    held
}

async fn join(app: &Arc<App>, sid: &str, text: &str, origin: &Value, work: bool, why: &str) -> Result<()> {
    let mut origin = origin.clone();
    origin["joined"] = json!(why);
    if work {
        return crate::sessions::send_message(app, sid, text, &[], Some(&origin)).await;
    }
    let what = crate::shared::text::line(&plain(text), 160);
    app.emit(sid, json!({ "type": "note", "text": format!("Update, nothing to do: {what}"), "noted": text, "origin": origin, "at": now_ms() }));
    Ok(())
}

async fn choose(app: &Arc<App>, a: &Agent, text: &str, origin: &Value) -> Option<(String, bool, String)> {
    let root = origin["ts"] == origin["threadTs"];
    if !root || slack_guest(origin) || slack_permission(origin).is_some() || !crate::engines::private::has_light(app) {
        return None;
    }
    let mut work = ongoing(app, a, origin);
    if work.is_empty() {
        return None;
    }
    let input = prompt(a, &work, &clock(now_ms()), &plain_of(text, origin));
    let limit = if watched(origin) { NOTICE_LIMIT } else { PERSON_LIMIT };
    let (on, needs_work, why) = match crate::engines::private::ask_light(app, "inbox", &input, limit, |raw| read(raw, work.len())).await {
        Ok(Choice::New) => return None,
        Ok(Choice::Work { on, why }) => (on, true, why),
        Ok(Choice::Note { on, why }) => (on, !watched(origin), why),
        Err(e) => {
            eprintln!("yardd: {}: could not tell where a Slack message belongs, so it starts a conversation: {e:#}", a.name);
            return None;
        }
    };
    Some((work.swap_remove(on).sid, needs_work, why))
}

fn plain_of(text: &str, origin: &Value) -> String {
    if watched(origin) {
        plain(text)
    } else {
        text.to_string()
    }
}

fn clock(ms: u64) -> String {
    i64::try_from(ms)
        .ok()
        .and_then(chrono::DateTime::from_timestamp_millis)
        .map(|t| t.with_timezone(&chrono::Local).format("%m-%d %H:%M").to_string())
        .unwrap_or_default()
}

fn ongoing(app: &App, a: &Agent, origin: &Value) -> Vec<Ongoing> {
    let channel = channel_of(slack_place(origin).unwrap_or(""));
    let since = now_ms().saturating_sub(ONGOING_MS);
    let ids: Vec<String> = conversations(app, a)
        .into_iter()
        .filter(|m| m.slack_place.as_deref().is_some_and(|key| channel_of(key) == channel && !key.ends_with('/')))
        .filter(|m| !m.archived && m.slack_access.is_none() && (if watched(origin) { m.status != "error" } else { m.status == "idle" && m.pending.is_empty() }))
        .map(|m| m.id)
        .collect();
    let mut found: Vec<(u64, Ongoing)> = {
        let sessions = app.sessions.lock().unwrap();
        ids.iter()
            .filter_map(|sid| {
                let s = sessions.get(sid)?;
                let last = s.events.iter().rev().find_map(|e| e["at"].as_u64()).unwrap_or(s.meta.created_at);
                let latest = s.events.iter().rev().find(|e| e["type"] == "user_message" || e["noted"].is_string())?;
                let said = s.events.iter().rev().find(|e| e["type"] == "assistant_message").and_then(|e| e["text"].as_str()).unwrap_or("(still working)");
                let text = latest["noted"].as_str().or(latest["text"].as_str()).unwrap_or("");
                let title = s.meta.title.rsplit(" · thread · ").next().unwrap_or("").to_string();
                let work = Ongoing {
                    sid: sid.clone(),
                    started: clock(s.meta.created_at),
                    last: clock(last),
                    title,
                    latest: plain_of(text, &latest["origin"]),
                    answer: said.to_string(),
                };
                (last >= since).then_some((last, work))
            })
            .collect()
    };
    found.sort_by_key(|(last, _)| std::cmp::Reverse(*last));
    found.into_iter().take(ONGOING_MAX).map(|(_, work)| work).collect()
}

pub async fn relocate(app: &Arc<App>, msg: &Value) -> Result<String> {
    let id = msg["agentId"].as_str().context("missing `agentId`")?;
    let a = app.agents.get(id).filter(|a| !a.hosted).context("no such agent")?;
    let key = msg["key"].as_str().context("missing `key`")?;
    let (sid, label) = if a.host == LOCAL {
        relocate_here(app, &a, msg).await?
    } else {
        let bare = |field: &str| msg[field].as_str().map(|sid| sid.rsplit(crate::shared::host_ref::SEP).next().unwrap_or(sid));
        let send = json!({ "op": "agent.hosted.relocate", "agentId": a.id, "sessionId": bare("sessionId"), "key": key, "to": bare("to") });
        let reply = call(app, &a.host, &host_name(app, &a.host), send).await?;
        let sid = reply["sessionId"].as_str().context("the host did not say which conversation")?;
        (format!("{}{}{sid}", a.host, crate::shared::host_ref::SEP), reply["label"].as_str().unwrap_or("").to_string())
    };
    crate::slack::places::record(app, &a.id, key, &label, &sid);
    Ok(sid)
}

pub async fn relocate_here(app: &Arc<App>, a: &Agent, msg: &Value) -> Result<(String, String)> {
    let from = msg["sessionId"].as_str().context("missing `sessionId`")?;
    let key = msg["key"].as_str().context("missing `key`")?;
    let to = msg["to"].as_str();
    let _one = app.slack.place_creation.lock().await;
    let mine = conversations(app, a);
    let meta = mine.iter().find(|m| m.id == from).context("no such conversation")?;
    if !meta.more_places.iter().any(|k| k == key) {
        bail!("Only a message Crew added to this task can move.");
    }
    if let Some(to) = to {
        let target = mine.iter().find(|m| m.id == to && m.id != from).context("no such conversation to move it to")?;
        if target.archived || target.slack_place.as_deref().map(channel_of) != Some(channel_of(key)) {
            bail!("A message can only move to an open conversation from the same channel.");
        }
    }
    let event = app.sessions.lock().unwrap().get(from).and_then(|s| placed(&s.events, key).cloned()).context("that message is gone")?;
    let text = event["noted"].as_str().or(event["text"].as_str()).unwrap_or("").to_string();
    let mut origin = event["origin"].clone();
    if let Some(o) = origin.as_object_mut() {
        o.remove("joined");
    }
    app.update_meta(from, |m| m.more_places.retain(|k| k != key));
    let sid = match to {
        Some(to) => {
            app.update_meta(to, |m| m.more_places.push(key.to_string()));
            join(app, to, &text, &origin, true, "you moved it here").await?;
            to.to_string()
        }
        None => start(app, a, &text, &origin)?,
    };
    let what = if to.is_some() { "Moved to another task" } else { "Moved to its own task" };
    app.emit(from, json!({ "type": "note", "text": format!("{what}: {}", crate::shared::text::line(&plain_of(&text, &origin), 120)), "session": sid }));
    Ok((sid, origin["placeLabel"].as_str().unwrap_or("").to_string()))
}
