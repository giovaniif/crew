use std::sync::Arc;
use std::time::Duration;

use serde_json::{json, Value};

use crate::app::{App, Backend, Delivery};
use crate::sessions::domain::sessions::{combine, item, user_message, Taken};

const STOP_GRACE: Duration = Duration::from_secs(5);

pub async fn begin(app: &Arc<App>, sid: &str, text: &str, attachments: &[Value], origin: Option<&Value>) {
    let items = [item(text, attachments, origin)];
    let wait = if mark_priority_start(app, sid) { None } else { app.guard.admit() };
    if let Some(reason) = wait {
        record(app, sid, &items, false);
        let mut queued = json!({ "type": "queued", "reason": reason, "text": text });
        if !attachments.is_empty() {
            queued["attachments"] = json!(attachments);
        }
        if crate::sessions::domain::origins::is_tagged(origin) {
            queued["origin"] = origin.cloned().unwrap_or_default();
        }
        app.emit(sid, queued);
        app.guard.enqueue(sid, &reason);
        return;
    }
    if !crate::engines::private::restricted(app, sid) && !app.meta(sid).is_some_and(|m| m.slack_place.is_some()) {
        if let Err(e) = start_engine(app, sid).await {
            record(app, sid, &items, false);
            fail_turn(app, sid, &e);
            return;
        }
    }
    send_turn(app, sid, &items).await;
}

pub async fn send_message(app: &Arc<App>, sid: &str, text: &str, files: &[Value], origin: Option<&Value>) -> anyhow::Result<()> {
    let next = take_message(app, sid, text, files, origin)?;
    follow_up(app, sid, next).await;
    Ok(())
}

pub fn take_message(app: &Arc<App>, sid: &str, text: &str, files: &[Value], origin: Option<&Value>) -> anyhow::Result<Taken> {
    app.cancel_claude_resume(sid, false);
    let meta = app.meta(sid).ok_or_else(|| anyhow::anyhow!("no such session"))?;
    if meta.task.is_some() {
        app.queue_message(sid, text, files, origin.filter(|o| crate::sessions::domain::origins::is_tagged(Some(o))));
        return Ok(if reads_at_once(app, sid) { Taken::Steer } else { Taken::Deliver });
    }
    if app.queue_while(sid, &["running", "needs_approval"], text, files, origin.filter(|o| crate::sessions::domain::origins::is_tagged(Some(o)))) {
        return Ok(if reads_at_once(app, sid) { Taken::Steer } else { Taken::Done });
    }
    if app.meta(sid).is_some_and(|m| m.status == "queued") {
        anyhow::bail!("this session is queued; start it first");
    }
    let mut items = app.take_all_queued(sid, |_| true);
    items.push(item(text, files, origin));
    Ok(match open_turn(app, sid, &items) {
        Some((text, attachments)) => Taken::Run(text, attachments),
        None => Taken::Done,
    })
}

fn reads_at_once(app: &App, sid: &str) -> bool {
    app.meta(sid).is_some_and(|m| m.reads_at_once())
}

pub async fn follow_up(app: &Arc<App>, sid: &str, next: Taken) {
    match next {
        Taken::Done => {}
        Taken::Deliver => Box::pin(deliver(app, sid, Delivery::NextTurn)).await,
        Taken::Steer => Box::pin(deliver(app, sid, Delivery::Steer)).await,
        Taken::Run(text, attachments) => run_engine_turn(app, sid, &text, &attachments).await,
    }
}

fn record(app: &App, sid: &str, items: &[Value], steered: bool) {
    let tagged = origins_of(items);
    let mut events = Vec::new();
    if tagged.is_empty() {
        let (text, files) = combine(items);
        events.push(user_message(&text, &files, None));
    } else {
        for i in items {
            let files = i["attachments"].as_array().cloned().unwrap_or_default();
            events.push(user_message(i["text"].as_str().unwrap_or(""), &files, Some(&i["origin"])));
        }
    }
    if !steered && (!tagged.is_empty() || app.meta(sid).is_some_and(|m| !m.answering.is_empty())) {
        app.update_meta(sid, |m| {
            if !std::mem::take(&mut m.answers_later) {
                m.answering.clear();
            }
            m.answering.extend(tagged);
        });
    }
    for mut ev in events {
        if steered {
            ev["steered"] = json!(true);
            ev["at"] = json!(crate::platform::clock::now_ms());
        }
        app.emit(sid, ev);
    }
}

fn mark_priority_start(app: &App, sid: &str) -> bool {
    let priority = app.meta(sid).is_some_and(|m| m.priority_slack_place());
    if priority {
        if let Some(pressure) = app.guard.current_pressure() {
            app.update_meta(sid, |m| m.priority_pressure = Some(pressure));
        }
    }
    priority
}

pub async fn start_queued(app: &Arc<App>, sid: &str) {
    mark_priority_start(app, sid);
    let queued = {
        let map = app.sessions.lock().unwrap();
        map.get(sid).and_then(|s| crate::sessions::domain::meta::queued_event(&s.events)).cloned()
    };
    let Some(text) = queued.as_ref().and_then(|e| e["text"].as_str()).map(str::to_string) else {
        fail_turn(app, sid, &anyhow::anyhow!("the queued prompt was lost"));
        return;
    };
    if !crate::engines::private::restricted(app, sid) && !app.meta(sid).is_some_and(|m| m.slack_place.is_some()) {
        if let Err(e) = start_engine(app, sid).await {
            fail_turn(app, sid, &e);
            return;
        }
    }
    let origin = queued.as_ref().map(|e| e["origin"].clone()).filter(Value::is_object);
    let attachments = queued.and_then(|e| e["attachments"].as_array().cloned()).unwrap_or_default();
    if let Some(origin) = origin.as_ref().filter(|o| crate::sessions::domain::origins::slack_guest(o)) {
        crate::slack::places::guest_turn(app, sid, &text, origin);
        return;
    }
    let cwd = app.meta(sid).map(|m| m.cwd).unwrap_or_default();
    let framed = crate::sessions::application::origins::engine_text(&text, origin.as_ref());
    start_turn(app, sid, &crate::engines::skills::expand(&cwd, &framed), &attachments).await;
}

fn login_stays(app: &App, sid: &str) -> anyhow::Result<()> {
    let leaving = app.meta(sid).is_some_and(|m| app.logins.is_signing_out(&m.engine, &m.account));
    anyhow::ensure!(!leaving, "This login is being signed out. Sign in again, then send your message.");
    Ok(())
}

pub async fn start_engine(app: &Arc<App>, sid: &str) -> anyhow::Result<()> {
    login_stays(app, sid)?;
    let engine = app.meta(sid).map(|m| m.engine).unwrap_or_default();
    match engine.as_str() {
        "codex" => crate::engines::codex::create(app, sid).await,
        "opencode" | "grok" | "gemini" | "antigravity" => crate::engines::acp::create(app, sid).await,
        _ => crate::engines::claude::create(app, sid).await,
    }
}

pub async fn deliver(app: &Arc<App>, sid: &str, when: Delivery) {
    match when {
        Delivery::NextTurn => {
            if let Some(meta) = app.meta(sid).filter(|m| m.task.is_some()) {
                crate::agents::pump(app, meta.agent.as_deref());
                return;
            }
            let items = app.take_all_queued(sid, |s| s == "idle");
            if items.is_empty() {
                return;
            }
            send_turn(app, sid, &items).await;
        }
        Delivery::Steer | Delivery::SteerOne(_) => {
            let engine = app.meta(sid).map(|m| m.engine).unwrap_or_default();
            if !crate::engines::can_steer(&engine) {
                return;
            }
            let manual = matches!(when, Delivery::SteerOne(_));
            let is_acp = matches!(engine.as_str(), "opencode" | "grok" | "gemini" | "antigravity");
            if !manual && is_acp && !crate::engines::acp::can_auto_steer(app, sid) {
                return;
            }
            let items: Vec<Value> = match when {
                Delivery::SteerOne(id) => {
                    let one: Vec<Value> = app.take_queued(sid, &id, true).into_iter().collect();
                    if one.iter().any(|i| !crate::sessions::domain::origins::can_steer(&i["origin"])) {
                        app.requeue(sid, one);
                        return;
                    }
                    one
                }
                _ => app.take_steerable(sid),
            };
            if items.is_empty() {
                return;
            }
            let (text, attachments) = engine_input(app, sid, &items);
            let tagged = origins_of(&items);
            if !tagged.is_empty() {
                app.update_meta(sid, |m| m.answering.extend(tagged.iter().cloned()));
            }
            let sent = match engine.as_str() {
                "codex" => crate::engines::codex::steer(app, sid, &text, &attachments).await.map(|()| crate::engines::acp::SteerOutcome::Steered(None)),
                "opencode" | "grok" | "gemini" | "antigravity" => crate::engines::acp::steer(app, sid, &text, &attachments).await,
                _ => crate::engines::claude::push(app, sid, &text, &attachments).map(|()| {
                    if manual || app.meta(sid).is_some_and(|m| m.agent.is_some()) {
                        crate::engines::claude::free(app, sid);
                    }
                    crate::engines::acp::SteerOutcome::Steered(None)
                }),
            };
            match sent {
                Ok(crate::engines::acp::SteerOutcome::Steered(deferred)) => {
                    record(app, sid, &items, true);
                    if let Some(finish) = deferred {
                        finish.run(app);
                    }
                }
                Ok(crate::engines::acp::SteerOutcome::Unsupported) => {
                    if !tagged.is_empty() {
                        app.update_meta(sid, |m| m.answering.retain(|o| !tagged.contains(o)));
                    }
                    if manual {
                        if let Some(turn) = running_turn(app, sid) {
                            if let Err(e) = interrupt(app, sid).await {
                                eprintln!("yardd: could not interrupt {sid} to steer: {e:#}");
                                app.requeue(sid, items);
                                return;
                            }
                            let wait = async {
                                while running_turn(app, sid) == Some(turn) {
                                    tokio::time::sleep(Duration::from_millis(50)).await;
                                }
                            };
                            if tokio::time::timeout(STOP_GRACE + Duration::from_secs(1), wait).await.is_err() || running_turn(app, sid).is_some() {
                                app.requeue(sid, items);
                                return;
                            }
                        }
                        send_turn(app, sid, &items).await;
                    } else {
                        app.requeue(sid, items);
                        if app.meta(sid).is_some_and(|m| m.status == "idle") {
                            Box::pin(deliver(app, sid, Delivery::NextTurn)).await;
                        }
                    }
                }
                Err(e) => {
                    eprintln!("yardd: could not steer {sid}: {e:#}");
                    if !tagged.is_empty() {
                        app.update_meta(sid, |m| m.answering.retain(|o| !tagged.contains(o)));
                    }
                    app.requeue(sid, items);
                    if app.meta(sid).is_some_and(|m| m.status == "idle") {
                        Box::pin(deliver(app, sid, Delivery::NextTurn)).await;
                    }
                }
            }
        }
    }
}

pub fn start_task_turn(app: &Arc<App>, sid: &str) -> bool {
    let Some(item) = app.claim_task_turn(sid, crate::agents::at_once(), app.guard.current_pressure()) else { return false };
    let (app, sid) = (app.clone(), sid.to_string());
    tokio::spawn(async move {
        crate::agents::catch_up(&app, &sid);
        if item["resumed"] == true {
            resume_task(&app, &sid, &item).await;
        } else {
            send_turn(&app, &sid, &[item]).await;
        }
    });
    true
}

async fn resume_task(app: &Arc<App>, sid: &str, item: &Value) {
    app.update_meta(sid, |m| m.answering = origins_of(std::slice::from_ref(item)));
    let (text, attachments) = engine_input(app, sid, std::slice::from_ref(item));
    app.emit(sid, json!({ "type": "note", "text": "Crew restarted during this task. It continues where it stopped." }));
    start_turn(app, sid, &crate::agents::resumed_input(&text), &attachments).await;
}

pub fn drop_queue(app: &App, sid: &str) -> Vec<Value> {
    let (theirs, mine): (Vec<Value>, Vec<Value>) = app
        .take_all_queued(sid, |_| true)
        .into_iter()
        .partition(|i| crate::sessions::domain::origins::is_tagged(Some(&i["origin"])) && i["origin"]["fromCrew"] != true);
    if !theirs.is_empty() {
        let origins = theirs.iter().map(|i| i["origin"].clone()).collect();
        app.owe(crate::sessions::domain::origins::Owed { sid: sid.to_string(), origins, status: "unread".into(), text: String::new() });
    }
    mine
}

pub async fn send_turn(app: &Arc<App>, sid: &str, items: &[Value]) {
    if let Some((text, attachments)) = open_turn(app, sid, items) {
        run_engine_turn(app, sid, &text, &attachments).await;
    }
}

fn open_turn(app: &Arc<App>, sid: &str, items: &[Value]) -> Option<(String, Vec<Value>)> {
    record(app, sid, items, false);
    if let [item] = items {
        if crate::sessions::domain::origins::slack_guest(&item["origin"]) {
            crate::slack::places::guest_turn(app, sid, item["text"].as_str().unwrap_or(""), &item["origin"]);
            return None;
        }
    }
    let (text, attachments) = engine_input(app, sid, items);
    app.emit(sid, json!({ "type": "turn_started" }));
    Some((text, attachments))
}

fn engine_input(app: &App, sid: &str, items: &[Value]) -> (String, Vec<Value>) {
    let cwd = app.meta(sid).map(|m| m.cwd).unwrap_or_default();
    let framed: Vec<Value> = items
        .iter()
        .map(|i| {
            let origin = Some(&i["origin"]).filter(|o| o.is_object());
            let text = crate::sessions::application::origins::engine_text(i["text"].as_str().unwrap_or(""), origin);
            json!({ "text": crate::engines::skills::expand(&cwd, &text), "attachments": i["attachments"] })
        })
        .collect();
    combine(&framed)
}

fn origins_of(items: &[Value]) -> Vec<Value> {
    items.iter().filter(|i| crate::sessions::domain::origins::is_tagged(Some(&i["origin"]))).map(|i| i["origin"].clone()).collect()
}

async fn start_turn(app: &Arc<App>, sid: &str, text: &str, attachments: &[Value]) {
    app.emit(sid, json!({ "type": "turn_started" }));
    run_engine_turn(app, sid, text, attachments).await;
}

pub async fn resume_claude_after_quota(app: Arc<App>) {
    let mut tick = tokio::time::interval(std::time::Duration::from_secs(2));
    loop {
        tick.tick().await;
        for (sid, last) in app.take_due_claude_resumes() {
            let app = app.clone();
            tokio::spawn(async move {
                let text = last["text"].as_str().unwrap_or_default();
                let prompt = format!(
                    "Continue the work from the interrupted turn. Check the current state before acting and avoid repeating work already done. Your last request was:\n\n{text}"
                );
                let attachments = last["attachments"].as_array().map(Vec::as_slice).unwrap_or_default();
                app.emit(&sid, json!({ "type": "note", "text": "Claude’s five-hour limit reset. Resuming this session." }));
                start_turn(&app, &sid, &prompt, attachments).await;
            });
        }
    }
}

pub async fn resume_slack_access(app: &Arc<App>, sid: &str, text: &str, origin: Value) {
    let input = crate::sessions::application::origins::engine_text(text, Some(&origin));
    app.update_meta(sid, |m| m.answering = vec![origin]);
    run_engine_turn(app, sid, &input, &[]).await;
}

async fn run_engine_turn(app: &Arc<App>, sid: &str, text: &str, attachments: &[Value]) {
    if let Err(e) = login_stays(app, sid) {
        fail_turn(app, sid, &e);
        return;
    }
    crate::slack::mirror_dm_prompts(app, sid).await;
    if app.meta(sid).is_some_and(|m| m.permission != "plan" && m.answering.iter().any(crate::sessions::domain::origins::forces_plan)) {
        let text = "This turn is read-only (Plan): it works on a notice from a watched Slack channel. Anything it wants to change waits for your approval.";
        app.emit(sid, json!({ "type": "note", "text": text }));
    }
    if let Some(m) = app.meta(sid).filter(|m| m.answering.iter().any(|o| crate::sessions::domain::origins::slack_permission(o).is_some())) {
        let mode = crate::sessions::application::origins::turn_permission(&m.permission, &m.answering);
        app.emit(sid, json!({ "type": "note", "text": format!("Slack teammate permissions for this turn: {mode}.") }));
    }
    if let Some(meta) = app.meta(sid) {
        if crate::workspace::git::ensure_folder(&meta.cwd).is_err() {
            let e = anyhow::anyhow!("This session's folder no longer exists: {}. Start a new session to keep working.", meta.cwd);
            fail_turn(app, sid, &e);
            return;
        }
    }
    let edits = crate::artifacts::pending_context(app, sid, true);
    let input = edits.as_ref().map(|(_, context)| format!("{context}\n\n{text}"));
    let original = input.as_deref().unwrap_or(text);
    let mut prepared = match crate::agents::prepare(app, sid, original).await {
        Ok(prepared) => prepared,
        Err(e) => {
            fail_turn(app, sid, &e);
            return;
        }
    };
    let engine = app.meta(sid).map(|m| m.engine).unwrap_or_default();
    let carried = crate::sessions::handoff::carried_brief(app, sid).await;
    if let Some(brief) = &carried {
        prepared.text = format!("{brief}\n\nThe user's new message:\n{}", prepared.text);
    }
    let needs_engine = app
        .sessions
        .lock()
        .unwrap()
        .get(sid)
        .is_some_and(|s| (s.meta.agent.is_some() || s.meta.carried.is_some()) && s.engine_ref.is_none() && matches!(s.backend, Backend::Pending));
    if needs_engine {
        if let Err(e) = start_engine(app, sid).await {
            fail_turn(app, sid, &e);
            return;
        }
    }
    let mut sent = send_to(app, sid, &engine, &prepared.text, attachments).await;
    if let Err(e) = &sent {
        if engine == "codex" && crate::engines::codex::thread_lost(e) && !crate::agents::may_refresh(app, sid) {
            eprintln!("yardd: {sid}: {e:#}; opening a new Codex thread for this conversation");
            let recap = crate::agents::recap_before(app, sid);
            sent = match crate::engines::codex::restart(app, sid).await {
                Ok(()) => {
                    app.emit(
                        sid,
                        json!({ "type": "note", "text": "Codex lost this conversation's thread. It carries on in a new one, with the conversation so far." }),
                    );
                    let again = if carried.is_some() { prepared.text.clone() } else { format!("{recap}{original}") };
                    send_to(app, sid, &engine, &again, attachments).await
                }
                Err(e) => Err(e.context("could not open a new Codex thread")),
            };
        } else if crate::agents::may_refresh(app, sid) {
            eprintln!("yardd: {sid}: {e:#}; starting a fresh context");
            app.update_meta(sid, |m| m.fresh_context = Some("the engine could not continue the conversation".into()));
            sent = match crate::agents::prepare(app, sid, original).await {
                Ok(again) => {
                    prepared = again;
                    send_to(app, sid, &engine, &prepared.text, attachments).await
                }
                Err(e) => Err(e),
            };
        }
    }
    if let Err(e) = sent {
        app.fail_open_turn(sid, &format!("{e:#}"));
    } else {
        if let Some((through, _)) = edits {
            app.emit(sid, json!({ "type": "artifact_edits_sent", "through": through }));
        }
        if carried.is_some() {
            app.update_meta(sid, |m| m.carried = None);
        }
        if prepared.style || prepared.tasks {
            app.update_meta(sid, |m| {
                m.chat_style |= prepared.style;
                m.knows_tasks |= prepared.tasks;
            });
        }
    }
}

async fn send_to(app: &Arc<App>, sid: &str, engine: &str, text: &str, attachments: &[Value]) -> anyhow::Result<()> {
    match engine {
        "codex" => crate::engines::codex::send(app, sid, text, attachments).await,
        "opencode" | "grok" | "gemini" | "antigravity" => crate::engines::acp::send(app, sid, text, attachments).await,
        _ => crate::engines::claude::send(app, sid, text, attachments).await,
    }
}

pub async fn approve(app: &Arc<App>, sid: &str, request_id: &str, decision: &str, answers: Option<&Value>) -> anyhow::Result<()> {
    let meta = app.meta(sid).ok_or_else(|| anyhow::anyhow!("no such session"))?;
    match meta.engine.as_str() {
        "codex" => crate::engines::codex::approve(app, sid, request_id, decision, answers).await,
        "opencode" | "grok" | "gemini" | "antigravity" => crate::engines::acp::approve(app, sid, request_id, decision, answers).await,
        _ => crate::engines::claude::approve(app, sid, request_id, decision, answers),
    }
}

pub fn approval_resolved(app: &App, sid: &str, request_id: &str, decision: &str) {
    app.emit(sid, json!({ "type": "approval_resolved", "requestId": request_id, "decision": decision }));
}

pub fn fail_turn(app: &Arc<App>, sid: &str, error: &anyhow::Error) {
    app.emit(sid, json!({ "type": "error", "message": format!("{error:#}") }));
    app.emit(sid, json!({ "type": "turn_completed", "status": "failed" }));
}

fn running_turn(app: &App, sid: &str) -> Option<usize> {
    let map = app.sessions.lock().unwrap();
    let s = map.get(sid)?;
    if s.meta.status != "running" && s.meta.status != "needs_approval" {
        return None;
    }
    s.events.iter().rposition(|e| e["type"] == "turn_started")
}

pub async fn interrupt(app: &Arc<App>, sid: &str) -> anyhow::Result<()> {
    let meta = app.meta(sid).ok_or_else(|| anyhow::anyhow!("no such session"))?;
    app.cancel_claude_resume(sid, true);
    let Some(turn) = running_turn(app, sid) else {
        return Ok(());
    };
    if meta.slack_place.is_some() && crate::slack::places::stop_guest_turn(app, sid)? {
        return Ok(());
    }
    let asked = match meta.engine.as_str() {
        "codex" => match tokio::time::timeout(STOP_GRACE, crate::engines::codex::interrupt(app, sid)).await {
            Ok(r) => r,
            Err(_) => Err(anyhow::anyhow!("Codex did not answer turn/interrupt")),
        },
        "opencode" | "grok" | "gemini" | "antigravity" => crate::engines::acp::interrupt(app, sid),
        _ => crate::engines::claude::interrupt(app, sid),
    };
    if let Err(e) = &asked {
        eprintln!("yardd: could not interrupt {sid}, ending the turn: {e:#}");
        force_stop(app, sid, &meta.engine);
        return Ok(());
    }
    let app = app.clone();
    let sid = sid.to_string();
    tokio::spawn(async move {
        tokio::time::sleep(STOP_GRACE).await;
        if running_turn(&app, &sid) == Some(turn) {
            force_stop(&app, &sid, &meta.engine);
        }
    });
    Ok(())
}

fn force_stop(app: &Arc<App>, sid: &str, engine: &str) {
    if engine == "codex" {
        crate::engines::codex::set_turn(app, sid, None);
    }
    if engine != "codex" && engine != "claude" {
        crate::engines::acp::end_turn_here(app, sid);
    }
    app.guard.turn_done(sid);
    let text = if engine == "claude" {
        "Claude Code did not stop, so its process was ended. The next message resumes the conversation.".to_string()
    } else {
        format!("{} did not stop the turn, so it was ended here.", crate::engines::name(engine))
    };
    app.emit(sid, json!({ "type": "note", "text": text }));
    app.emit(sid, json!({ "type": "turn_completed", "status": "interrupted" }));
    if engine == "claude" {
        crate::engines::claude::kill(app, sid);
    }
}

pub async fn send_artifact_now(app: &Arc<App>, sid: &str) -> anyhow::Result<()> {
    if crate::artifacts::pending_context(app, sid, false).is_none() {
        return Ok(());
    }
    if let Some(turn) = running_turn(app, sid) {
        interrupt(app, sid).await?;
        let wait = async {
            while running_turn(app, sid) == Some(turn) {
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
        };
        tokio::time::timeout(STOP_GRACE + Duration::from_secs(1), wait).await.map_err(|_| anyhow::anyhow!("the running turn did not stop"))?;
        if running_turn(app, sid).is_some() {
            return Ok(());
        }
    }
    if crate::artifacts::pending_context(app, sid, false).is_some() {
        send_message(app, sid, "Continue with my Canvas changes.", &[], None).await?;
    }
    Ok(())
}
