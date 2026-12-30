use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};

use anyhow::{bail, Context, Result};
use serde_json::{json, Value};

use crate::agents::application::agents::{conversations, folder, launch, set_chat};
use crate::agents::domain::agents::{Agent, LOCAL};
use crate::agents::domain::inbox::plain;
use crate::agents::domain::tasks::{
    being_answered, cut_off, last_turn, listed, news, quote, result_text, turn_in_line, watched, Ended, Work, RESUME, TITLE_CHARS,
};
use crate::app::App;
use crate::platform::clock::now_ms;
use crate::sessions::{Meta, Task};
use crate::shared::text::line;

const LISTED_MAX: usize = 20;

#[derive(Default)]
pub struct Tasks {
    reported: Mutex<HashMap<String, usize>>,
    failing: Mutex<HashSet<String>>,
}

pub fn at_once() -> usize {
    std::env::var("YARD_TASKS_AT_ONCE").ok().and_then(|v| v.trim().parse().ok()).filter(|n| *n > 0).unwrap_or(3)
}

pub fn runs_tasks(a: &Agent, sid: &str) -> bool {
    !a.hosted && a.host == LOCAL && a.chat.as_deref() == Some(sid)
}

pub struct New<'a> {
    pub title: &'a str,
    pub text: &'a str,
    pub files: &'a [Value],
    pub origin: Option<&'a Value>,
    pub task: Task,
}

pub fn open(app: &Arc<App>, a: &Agent, new: New) -> Result<String> {
    let (engine, model, effort) = launch(app, a)?;
    let cwd = folder(a)?;
    let sid = app.insert_session(&engine, &model, &effort, &cwd, new.title, None, false, &a.account, None, Some(&a.id))?;
    app.update_meta(&sid, |m| {
        m.status = "idle".into();
        m.permission = a.permission.clone();
        m.title_source = Some("user".into());
        m.slack_place = new.origin.and_then(crate::sessions::origins::slack_place).map(str::to_string);
        m.task = Some(new.task);
    });
    app.queue_message(&sid, new.text, new.files, new.origin);
    pump(app, Some(&a.id));
    Ok(sid)
}

pub fn pump(app: &Arc<App>, agent: Option<&str>) {
    let mut waiting: Vec<((u8, u64), String)> = {
        let sessions = app.sessions.lock().unwrap();
        sessions
            .values()
            .filter(|s| s.meta.waits_in_line() && agent.is_none_or(|a| s.meta.agent.as_deref() == Some(a)))
            .map(|s| (turn_in_line(&s.meta.pending[0]), s.meta.id.clone()))
            .collect()
    };
    waiting.sort();
    for (_, sid) in waiting {
        crate::sessions::start_task_turn(app, &sid);
    }
}

pub fn catch_up(app: &App, sid: &str) {
    let Some(meta) = app.meta(sid).filter(|m| m.task.is_some()) else { return };
    let Some(a) = meta.agent.as_deref().and_then(|id| app.agents.get(id)) else { return };
    let (Ok((engine, model, effort)), Ok(cwd)) = (launch(app, &a), folder(&a)) else { return };
    let why = if engine != meta.engine {
        "its engine changed"
    } else if model != meta.model {
        "its model changed"
    } else if a.account != meta.account {
        "its account changed"
    } else if cwd != meta.cwd {
        "where it works changed"
    } else {
        ""
    };
    if why.is_empty() && effort == meta.effort && a.permission == meta.permission {
        return;
    }
    let started = app.sessions.lock().unwrap().get(sid).is_some_and(|s| s.engine_ref.is_some());
    app.update_meta(sid, |m| {
        if !why.is_empty() && started {
            m.fresh_context = Some(why.into());
        }
        m.engine = engine;
        m.model = model;
        m.effort = effort;
        m.account = a.account.clone();
        m.cwd = cwd;
        m.permission = a.permission.clone();
    });
}

pub async fn ensure_chat(app: &Arc<App>, id: &str) -> Option<String> {
    let known = || app.agents.get(id).and_then(|a| a.chat).filter(|sid| app.meta(sid).is_some());
    if let Some(sid) = known() {
        return Some(sid);
    }
    let _one = app.agents.creating_chat.lock().await;
    if let Some(sid) = known() {
        return Some(sid);
    }
    let a = app.agents.get(id).filter(|a| !a.hosted && a.host == LOCAL)?;
    let (engine, model, effort) = launch(app, &a).ok()?;
    let sid = app.insert_session(&engine, &model, &effort, &folder(&a).ok()?, &a.name, None, false, &a.account, None, Some(id)).ok()?;
    app.update_meta(&sid, |m| {
        m.status = "idle".into();
        m.permission = a.permission.clone();
    });
    set_chat(app, id, &sid);
    Some(sid)
}

fn mark(meta: &Meta, quoted: Value) -> Value {
    let mut mark = json!({ "id": meta.id, "title": meta.title });
    if let (Some(mark), Some(quoted)) = (mark.as_object_mut(), quoted.as_object()) {
        mark.extend(quoted.clone());
    }
    mark
}

fn tell(app: &App, chat: &str, event: Value) {
    app.emit(chat, event);
    app.update_meta(chat, |m| {
        m.turn_ended_at = Some(now_ms());
        m.last_turn = Some("completed".into());
    });
}

fn asked_of(app: &App, meta: &Meta) -> Value {
    let asked = {
        let sessions = app.sessions.lock().unwrap();
        let events = sessions.get(&meta.id).map(|s| s.events.as_slice()).unwrap_or_default();
        events.iter().rev().find(|e| e["type"] == "user_message").cloned().unwrap_or(Value::Null)
    };
    quote(meta.task.as_ref().map_or("", |t| &t.ask), &asked, plain)
}

pub async fn report(app: &Arc<App>, sid: &str) {
    let Some(meta) = app.meta(sid).filter(|m| !m.answers_later && m.claude_resume_at.is_none()) else { return };
    let (Some(task), Some(id)) = (meta.task.as_ref(), meta.agent.as_deref()) else { return };
    let ended = app.sessions.lock().unwrap().get(sid).and_then(|s| last_turn(&s.events));
    let Some(ended) = ended.filter(|e| !e.restarted) else { return };
    if app.agents.tasks.reported.lock().unwrap().insert(sid.to_string(), ended.seq) == Some(ended.seq) {
        return;
    }
    if ended.status == "completed" && task.resumed {
        app.update_meta(sid, |m| m.task.iter_mut().for_each(|t| t.resumed = false));
    }
    if !worth_telling(app, id, &ended) {
        return;
    }
    let Some(chat) = ensure_chat(app, id).await else { return };
    let quoted = quote(&task.ask, &ended.asked, plain);
    if ended.status == "interrupted" {
        return stopped(app, &chat, &meta);
    }
    let failed = ended.status != "completed";
    let mut mark = mark(&meta, quoted);
    if failed {
        mark["failed"] = json!(true);
    }
    let text = result_text(&ended.status, &ended.text);
    tell(app, &chat, json!({ "type": "assistant_message", "itemId": app.id("task-"), "text": text, "task": mark }));
    if let Some(dm) = task.dm.clone() {
        app.owe(crate::sessions::origins::Owed { sid: chat, origins: vec![dm], status: "completed".into(), text });
    }
}

fn worth_telling(app: &App, agent: &str, ended: &Ended) -> bool {
    if !watched(&ended.asked["origin"]) {
        return true;
    }
    let mut failing = app.agents.tasks.failing.lock().unwrap();
    match ended.status.as_str() {
        "failed" => failing.insert(agent.to_string()),
        "completed" => {
            failing.remove(agent);
            false
        }
        _ => false,
    }
}

fn stopped(app: &App, chat: &str, meta: &Meta) {
    tell(app, chat, json!({ "type": "note", "text": format!("Stopped: {}", meta.title), "session": meta.id, "task": mark(meta, Value::Null) }));
}

pub async fn needs_owner(app: &Arc<App>, meta: &Meta, message: &str) -> Option<String> {
    let chat = ensure_chat(app, meta.agent.as_deref()?).await?;
    let mut mark = mark(meta, asked_of(app, meta));
    mark["asks"] = json!(true);
    tell(app, &chat, json!({ "type": "assistant_message", "itemId": app.id("task-"), "text": message, "task": mark }));
    Some(chat)
}

pub async fn stop(app: &Arc<App>, sid: &str) -> Result<Vec<Value>> {
    let meta = app.meta(sid).filter(|m| m.task.is_some()).context("no such task")?;
    let waited = meta.waits_in_line();
    let mine = crate::sessions::drop_queue(app, sid);
    if !waited {
        crate::sessions::interrupt(app, sid).await?;
        return Ok(mine);
    }
    if let Some(chat) = meta.agent.as_deref().and_then(|id| app.agents.get(id)).and_then(|a| a.chat).filter(|c| app.meta(c).is_some()) {
        stopped(app, &chat, &meta);
    }
    Ok(Vec::new())
}

pub fn resume(app: &Arc<App>) {
    let cut: Vec<String> = app.sessions.lock().unwrap().values().filter(|s| cut_by_restart(s)).map(|s| s.meta.id.clone()).collect();
    for sid in cut {
        let id = app.id("q");
        let item = app.sessions.lock().unwrap().get(&sid).and_then(|s| cut_off(&s.events, &id));
        let Some(item) = item else { continue };
        app.update_meta(&sid, |m| m.task.iter_mut().for_each(|t| t.resumed = true));
        app.requeue(&sid, vec![item]);
    }
}

fn cut_by_restart(s: &crate::app::Session) -> bool {
    s.meta.task.as_ref().is_some_and(|t| !t.resumed)
        && s.meta.status == "idle"
        && s.events.iter().rev().find(|e| e["type"] == "turn_completed").is_some_and(|e| e["restarted"] == true)
}

pub fn resumed_input(text: &str) -> String {
    format!("{RESUME}{text}")
}

fn state_of(m: &Meta) -> &'static str {
    match m.status.as_str() {
        "running" => "running",
        "needs_approval" => "waiting for the user's approval",
        "error" => "broken",
        _ if m.waits_in_line() => "waiting in line",
        _ if m.claude_resume_at.is_some() => "waiting for Claude's usage limit to reset",
        _ if m.answers_later => "waiting for its background work",
        _ => "finished",
    }
}

fn mine(app: &App, a: &Agent) -> Vec<Meta> {
    let mut list: Vec<Meta> = conversations(app, a).into_iter().filter(|m| m.task.is_some() && !m.archived).collect();
    list.sort_by_key(|m| (state_of(m) == "finished", std::cmp::Reverse(m.updated_at)));
    list
}

fn work(list: impl Iterator<Item = Meta>) -> Vec<Work> {
    list.map(|m| Work { state: state_of(&m), id: m.id, title: m.title }).collect()
}

pub fn news_for(app: &App, a: &Agent, sid: &str) -> String {
    let open = work(mine(app, a).into_iter().filter(|m| state_of(m) != "finished").take(LISTED_MAX));
    let sessions = app.sessions.lock().unwrap();
    news(sessions.get(sid).map(|s| s.events.as_slice()).unwrap_or_default(), &open)
}

fn find(app: &App, a: &Agent, name: &str) -> Result<Meta> {
    let list = mine(app, a);
    let same = |m: &&Meta| m.id == name || m.title.eq_ignore_ascii_case(name);
    if let Some(m) = list.iter().find(same) {
        return Ok(m.clone());
    }
    let known = work(list.into_iter().take(LISTED_MAX));
    bail!("You have no task {name}. {}", if known.is_empty() { "You have no tasks yet.".into() } else { format!("Your tasks:\n{}", listed(&known)) })
}

pub async fn tool(app: &Arc<App>, a: &Agent, sid: &str, answering: &[Value], tool: &str, args: &Value) -> Result<String> {
    if !runs_tasks(a, sid) {
        bail!("Only your chat with the user can start or change tasks.");
    }
    let arg = |k: &str| args[k].as_str().unwrap_or("").trim().to_string();
    if tool == "list_tasks" {
        let list = work(mine(app, a).into_iter().take(LISTED_MAX));
        return Ok(if list.is_empty() { "You have no tasks yet.".into() } else { listed(&list) });
    }
    if answering.iter().any(|o| crate::sessions::origins::kind(o) == "agent" || crate::sessions::origins::read_only(o)) {
        bail!("Not done: another agent waits for the answer of this turn, so do the work here.");
    }
    let (said, files) = {
        let sessions = app.sessions.lock().unwrap();
        being_answered(sessions.get(sid).map(|s| s.events.as_slice()).unwrap_or_default())
    };
    let dm = answering.iter().find(|o| o["sharedDm"] == true).cloned();
    let hops = crate::sessions::origins::next_hops(answering) - 1;
    match tool {
        "start_task" => {
            let (title, instructions) = (line(&arg("title"), TITLE_CHARS), arg("instructions"));
            if title.is_empty() || instructions.is_empty() {
                bail!("Not started: a task needs a title and instructions.");
            }
            let request = arg("request");
            let ask = if request.is_empty() { said } else { request };
            let task = Task { ask, dm, hops, resumed: false };
            let id = open(app, a, New { title: &title, text: &instructions, files: &files, origin: None, task })?;
            let waits = app.meta(&id).is_some_and(|m| m.waits_in_line());
            let state = if waits { "It waits in line until another task ends." } else { "It is running." };
            Ok(format!("Started \"{title}\" (task {id}). {state} Its result will be posted in this chat by itself. Tell the user in one short line, then end your turn."))
        }
        "message_task" => {
            let (to, text) = (find(app, a, &arg("task"))?, arg("text"));
            if text.is_empty() {
                bail!("Not sent: the message is empty.");
            }
            app.update_meta(&to.id, |m| {
                m.task = Some(Task { ask: if said.is_empty() { text.clone() } else { said }, dm, hops, resumed: false });
            });
            crate::sessions::send_message(app, &to.id, &text, &files, None).await?;
            Ok(format!("Sent to \"{}\" (task {}). Its answer will be posted in this chat by itself.", to.title, to.id))
        }
        _ => {
            let to = find(app, a, &arg("task"))?;
            if state_of(&to) == "finished" {
                return Ok(format!("\"{}\" already finished.", to.title));
            }
            stop(app, &to.id).await?;
            Ok(format!("Stopped \"{}\".", to.title))
        }
    }
}

pub fn reply(app: &Arc<App>, sid: &str, text: &str, files: &[Value]) -> Result<crate::sessions::Taken> {
    let meta = app.meta(sid).filter(|m| m.task.is_some()).context("no such task")?;
    let agent = meta.agent.as_deref().and_then(|id| app.agents.get(id)).context("no such agent")?;
    if text.is_empty() && files.is_empty() {
        bail!("the message is empty");
    }
    app.update_meta(sid, |m| m.task.iter_mut().for_each(|t| t.ask = text.to_string()));
    let next = crate::sessions::take_message(app, sid, text, files, None)?;
    if let Some(chat) = agent.chat.filter(|c| app.meta(c).is_some()) {
        let mut said = json!({ "type": "user_message", "text": text, "steered": true, "task": mark(&meta, Value::Null) });
        if !files.is_empty() {
            said["attachments"] = json!(files);
        }
        app.emit(&chat, said);
    }
    Ok(next)
}
