mod common;

use std::time::Duration;

use common::*;
use serde_json::{json, Value};

async fn ready(c: &mut Client) {
    c.wait_for("models ready", |m| {
        (m["op"] == "models" || m["op"] == "snapshot") && m["hostId"].is_null() && m["models"]["codex"].as_array().is_some_and(|a| !a.is_empty())
    })
    .await;
}

async fn mate(c: &mut Client, extra: Value) -> String {
    let from = c.mark();
    let mut agent = json!({ "name": "TEST-Helper", "engine": "codex", "model": MODEL });
    agent.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
    c.send(json!({ "op": "agent.save", "agent": agent, "ref": "save" })).await;
    let reply = c.wait_after(from, "agent.save reply", |m| m["ref"] == "save").await;
    assert_eq!(reply["op"], "agent.saved", "{reply}");
    reply["agent"]["id"].as_str().unwrap().to_string()
}

async fn ask(c: &mut Client, agent: &str, text: &str) -> String {
    let from = c.mark();
    let r = format!("ask-{from}");
    c.send(json!({ "op": "agent.ask", "agentId": agent, "text": text, "ref": r })).await;
    let reply = c.wait_after(from, "agent.ask reply", |m| m["ref"] == r.as_str()).await;
    assert_eq!(reply["op"], "created", "{reply}");
    reply["sessionId"].as_str().unwrap().to_string()
}

fn start(title: &str, instructions: &str, request: &str) -> String {
    format!("[[tool start_task {}]]", json!({ "title": title, "instructions": instructions, "request": request }))
}

fn tool(name: &str, args: Value) -> String {
    format!("[[tool {name} {args}]]")
}

fn calls(sb: &Sandbox, tool: &str) -> Vec<Value> {
    let log = std::fs::read_to_string(sb.fake_state().join("agent-tools.jsonl")).unwrap_or_default();
    log.lines().map(|l| serde_json::from_str::<Value>(l).unwrap()).filter(|r| r["tool"] == tool).collect()
}

fn latest(c: &Client, sid: &str) -> Value {
    let of = |m: &Value| match m["op"].as_str() {
        Some("session") if m["session"]["id"] == sid => Some(m["session"].clone()),
        Some("snapshot") => m["sessions"].as_array().and_then(|l| l.iter().find(|s| s["id"] == sid)).cloned(),
        _ => None,
    };
    c.log.iter().rev().find_map(of).unwrap_or_else(|| panic!("no session {sid}"))
}

async fn task(c: &mut Client, title: &str) -> String {
    let m = c.wait_for(&format!("the task {title}"), |m| m["op"] == "session" && m["session"]["title"] == title && m["session"]["task"].is_object()).await;
    m["session"]["id"].as_str().unwrap().to_string()
}

async fn posted(c: &mut Client, chat: &str, title: &str) -> Value {
    let m = c
        .wait_for(&format!("the result of {title} in the chat"), |m| {
            is_event(m, chat) && m["event"]["type"] == "assistant_message" && m["event"]["task"]["title"] == title
        })
        .await;
    m["event"].clone()
}

fn inputs(sb: &Sandbox) -> Vec<String> {
    sb.turn_inputs().iter().filter_map(|i| i[0]["text"].as_str().map(str::to_string)).collect()
}

#[tokio::test]
async fn one_chat_runs_several_tasks_and_each_result_quotes_its_request() {
    let sb = Sandbox::new("tasks-parallel");
    let d = sb.start();
    let mut c = d.client().await;
    ready(&mut c).await;
    let id = mate(&mut c, json!({})).await;
    let both = format!("{}{}", start("TEST-logs", "TEST-read the logs [slow]", "read the logs"), start("TEST-login", "TEST-fix the login", "fix the login"));
    let chat = ask(&mut c, &id, &both).await;
    assert_eq!(c.wait_turn_done(&chat, 0).await["status"], "completed");
    assert!(calls(&sb, "start_task").iter().all(|r| r["isError"] == false && r["text"].as_str().unwrap().contains("It is running.")));
    let chat_input = inputs(&sb).into_iter().find(|t| t.contains("start_task {")).unwrap();
    assert!(chat_input.contains("<parallel_work>") && !chat_input.contains("<task>\n"), "{chat_input}");

    let slow = task(&mut c, "TEST-logs").await;
    let result = posted(&mut c, &chat, "TEST-login").await;
    assert_eq!((result["text"].as_str(), result["task"]["quote"].as_str()), (Some("Echo: TEST-fix the login"), Some("fix the login")), "{result}");
    assert_eq!(latest(&c, &slow)["status"], "running", "the other one keeps going");
    let task_input = inputs(&sb).into_iter().find(|t| t.ends_with("TEST-fix the login")).unwrap();
    assert!(task_input.contains("<task>\n") && task_input.contains("TEST-login") && !task_input.contains("<parallel_work>"), "{task_input}");

    let seq = c.next_seq(&chat);
    assert_eq!(ask(&mut c, &id, "TEST-are you there?").await, chat, "still one chat");
    c.wait_turn_done(&chat, seq).await;
    let told = inputs(&sb).pop().unwrap();
    assert!(told.contains(&format!("- {slow} (running): TEST-logs")) && told.contains("Echo: TEST-fix the login"), "{told}");
    let seq = c.next_seq(&chat);
    ask(&mut c, &id, "TEST-anything new?").await;
    c.wait_turn_done(&chat, seq).await;
    assert!(!inputs(&sb).pop().unwrap().contains("TEST-fix the login"), "a result is told once");

    c.send(json!({ "op": "session.interrupt", "sessionId": slow })).await;
    let note = c.wait_for("the stop in the chat", |m| is_event(m, &chat) && m["event"]["type"] == "note" && m["event"]["session"] == slow.as_str()).await;
    assert_eq!(note["event"]["text"], "Stopped: TEST-logs");
    d.stop();
}

#[tokio::test]
async fn tasks_past_the_limit_wait_in_line_and_a_waiting_one_can_be_stopped() {
    let sb = Sandbox::new("tasks-limit");
    let d = sb.start_with(&[("YARD_TASKS_AT_ONCE", "1")]);
    let mut c = d.client().await;
    ready(&mut c).await;
    let id = mate(&mut c, json!({})).await;
    let three: String = ["TEST-a", "TEST-b", "TEST-c"].iter().map(|t| start(t, if *t == "TEST-a" { "[slow] a" } else { "quick" }, t)).collect();
    let chat = ask(&mut c, &id, &three).await;
    c.wait_turn_done(&chat, 0).await;
    let (a, b, last) = (task(&mut c, "TEST-a").await, task(&mut c, "TEST-b").await, task(&mut c, "TEST-c").await);
    assert_eq!(calls(&sb, "start_task").iter().filter(|r| r["text"].as_str().unwrap().contains("waits in line")).count(), 2);
    c.drain_for(Duration::from_millis(400)).await;
    assert_eq!((latest(&c, &b)["status"].as_str(), latest(&c, &b)["pending"].as_array().map(Vec::len)), (Some("idle"), Some(1)));

    c.send(json!({ "op": "session.interrupt", "sessionId": b })).await;
    c.wait_for("the waiting task dropped", |m| is_event(m, &chat) && m["event"]["text"] == "Stopped: TEST-b").await;
    let seq = c.next_seq(&chat);
    ask(&mut c, &id, &tool("stop_task", json!({ "task": a }))).await;
    c.wait_turn_done(&chat, seq).await;
    assert_eq!(calls(&sb, "stop_task")[0]["text"], "Stopped \"TEST-a\".");
    posted(&mut c, &chat, "TEST-c").await;
    assert_eq!(c.events(&last).iter().filter(|e| e["type"] == "turn_started").count(), 1);
    assert!(c.events(&b).is_empty(), "a task stopped in line never ran");
    d.stop();
}

#[tokio::test]
async fn short_of_memory_one_task_runs_at_a_time() {
    let sb = Sandbox::new("tasks-pressure");
    let readings = sb.root.join("readings.json");
    std::fs::write(&readings, "{}").unwrap();
    let d = sb.start_with(&[("YARD_MIN_FREE_GB", "0.5"), ("YARD_TEST_READINGS", readings.to_str().unwrap())]);
    let mut c = d.client().await;
    ready(&mut c).await;
    let id = mate(&mut c, json!({})).await;
    let chat = ask(&mut c, &id, "TEST-hello").await;
    c.wait_turn_done(&chat, 0).await;
    std::fs::write(&readings, r#"{"memFree":100000000}"#).unwrap();
    c.wait_for("pressure", |m| m["op"] == "host" && m["host"]["pressure"].is_string()).await;
    let seq = c.next_seq(&chat);
    ask(&mut c, &id, &format!("{}{}", start("TEST-one", "[slow] one", "one"), start("TEST-two", "two", "two"))).await;
    c.wait_turn_done(&chat, seq).await;
    let (one, two) = (task(&mut c, "TEST-one").await, task(&mut c, "TEST-two").await);
    assert_eq!((latest(&c, &one)["status"].as_str(), latest(&c, &two)["status"].as_str()), (Some("running"), Some("idle")));
    std::fs::write(&readings, "{}").unwrap();
    posted(&mut c, &chat, "TEST-two").await;
    d.stop();
}

#[tokio::test]
async fn a_follow_up_reaches_the_task_from_the_chat_or_from_its_result() {
    let sb = Sandbox::new("tasks-follow-up");
    let d = sb.start();
    let mut c = d.client().await;
    ready(&mut c).await;
    let id = mate(&mut c, json!({})).await;
    let chat = ask(&mut c, &id, &start("TEST-report", "TEST-write it", "write the report")).await;
    let sid = task(&mut c, "TEST-report").await;
    posted(&mut c, &chat, "TEST-report").await;

    let from = c.mark();
    ask(&mut c, &id, &tool("message_task", json!({ "task": "test-REPORT", "text": "TEST-shorter" }))).await;
    let again = c.wait_after(from, "the follow-up's result", |m| is_event(m, &chat) && m["event"]["text"] == "Echo: TEST-shorter").await;
    assert_eq!(again["event"]["task"]["id"], sid.as_str());

    let from = c.mark();
    c.send(json!({ "op": "task.reply", "sessionId": sid, "text": "TEST-in English", "ref": "reply" })).await;
    c.wait_after(from, "the reply taken", |m| m["op"] == "session.took" && m["ref"] == "reply").await;
    let said = c.wait_after(from, "the reply in the chat", |m| is_event(m, &chat) && m["event"]["type"] == "user_message").await;
    assert_eq!((said["event"]["text"].as_str(), said["event"]["task"]["id"].as_str()), (Some("TEST-in English"), Some(sid.as_str())));
    let back = c.wait_after(from, "its answer", |m| is_event(m, &chat) && m["event"]["text"] == "Echo: TEST-in English").await;
    assert_eq!(back["event"]["task"]["quote"], "TEST-in English");
    assert_eq!(c.events(&chat).iter().filter(|e| e["type"] == "turn_started").count(), 2, "a direct reply costs the chat no turn");

    let from = c.mark();
    c.send(json!({ "op": "task.reply", "sessionId": chat, "text": "x" })).await;
    assert!(c.wait_error(from, "task.reply").await.contains("no such task"));
    d.stop();
}

#[tokio::test]
async fn a_restart_picks_up_what_was_running_once_and_what_waited() {
    let sb = Sandbox::new("tasks-restart");
    let env = [("YARD_TASKS_AT_ONCE", "1"), ("YARD_KEEPER", "0")];
    let d = sb.start_with(&env);
    let mut c = d.client().await;
    ready(&mut c).await;
    let id = mate(&mut c, json!({})).await;
    let chat = ask(&mut c, &id, &format!("{}{}", start("TEST-long", "[slow] TEST-dig", "dig"), start("TEST-next", "TEST-quick", "quick"))).await;
    c.wait_turn_done(&chat, 0).await;
    let long = task(&mut c, "TEST-long").await;
    c.wait_event(&long, "turn_started", 0).await;
    d.stop();

    let d = sb.start_with(&env);
    let mut c = d.client().await;
    let again = |sb: &Sandbox| inputs(sb).into_iter().find(|t| t.contains("Crew restarted while you were working on this"));
    for _ in 0..100 {
        if again(&sb).is_some() {
            break;
        }
        c.drain_for(Duration::from_millis(100)).await;
    }
    assert!(again(&sb).expect("the task runs again").ends_with("[slow] TEST-dig"));
    d.stop();

    let d = sb.start_with(&env);
    let mut c = d.client().await;
    let result = posted(&mut c, &chat, "TEST-next").await;
    assert_eq!(result["text"], "Echo: TEST-quick");
    c.send(json!({ "op": "session.open", "sessionId": chat })).await;
    let history = c.wait_for("the chat", |m| m["op"] == "history" && m["sessionId"] == chat.as_str()).await;
    let failed: Vec<&Value> = history["events"].as_array().unwrap().iter().filter(|e| e["task"]["failed"] == true).collect();
    assert_eq!(failed.len(), 1, "cut off twice, so it says so: {history}");
    assert_eq!(failed[0]["task"]["title"], "TEST-long");
    d.stop();
}

#[tokio::test]
async fn a_task_takes_new_settings_when_its_turn_ends() {
    let sb = Sandbox::new("tasks-settings");
    let d = sb.start();
    let mut c = d.client().await;
    ready(&mut c).await;
    let id = mate(&mut c, json!({ "permission": "ask" })).await;
    let chat = ask(&mut c, &id, &start("TEST-dig", "[slow] TEST-dig", "dig")).await;
    c.wait_turn_done(&chat, 0).await;
    let sid = task(&mut c, "TEST-dig").await;
    c.wait_event(&sid, "assistant_delta", 0).await;
    let from = c.mark();
    assert_eq!(mate(&mut c, json!({ "id": id, "permission": "full" })).await, id, "a running task does not block a change");
    c.wait_after(from, "the chat's new permission", |m| m["op"] == "session" && m["session"]["id"] == chat.as_str() && m["session"]["permission"] == "full")
        .await;
    assert_eq!(latest(&c, &sid)["permission"], "ask");
    c.send(json!({ "op": "session.interrupt", "sessionId": sid })).await;
    c.wait_turn_done(&sid, 0).await;
    let seq = c.next_seq(&sid);
    c.send(json!({ "op": "task.reply", "sessionId": sid, "text": "TEST-go on" })).await;
    c.wait_turn_done(&sid, seq).await;
    assert_eq!(latest(&c, &sid)["permission"], "full");
    d.stop();
}

#[tokio::test]
async fn connecting_a_service_once_answers_every_task_that_waits_for_it() {
    let sb = Sandbox::new("tasks-connector");
    let d = sb.start();
    let mut c = d.client().await;
    ready(&mut c).await;
    let id = mate(&mut c, json!({})).await;
    let needs = |reason: &str| tool("request_connector", json!({ "service": "Linear", "reason": reason }));
    let chat = ask(&mut c, &id, &format!("{}{}", start("TEST-one", &needs("TEST-one"), "one"), start("TEST-two", &needs("TEST-two"), "two"))).await;
    c.wait_turn_done(&chat, 0).await;
    let (one, two) = (task(&mut c, "TEST-one").await, task(&mut c, "TEST-two").await);
    for sid in [&one, &two] {
        c.wait_turn_done(sid, 0).await;
    }
    let request = latest(&c, &one)["needsConnector"][0].clone();
    assert_eq!(request["reason"], "TEST-one");
    let (first, second) = (c.next_seq(&one), c.next_seq(&two));
    c.send(json!({ "op": "connector.resolve", "sessionId": one, "requestId": request["requestId"], "outcome": "connected" })).await;
    c.wait_turn_done(&one, first).await;
    c.wait_turn_done(&two, second).await;
    assert!(latest(&c, &two)["needsConnector"].is_null());
    d.stop();
}

#[tokio::test]
async fn only_the_chat_starts_tasks_and_never_while_another_mate_waits_for_its_answer() {
    let sb = Sandbox::new("tasks-only-chat");
    let d = sb.start();
    let mut c = d.client().await;
    ready(&mut c).await;
    let id = mate(&mut c, json!({})).await;
    mate(&mut c, json!({ "name": "TEST-Other" })).await;
    let inner = start("TEST-inner", "x", "x");
    let chat = ask(&mut c, &id, &start("TEST-outer", &inner, "outer")).await;
    let result = posted(&mut c, &chat, "TEST-outer").await;
    assert!(result["text"].as_str().unwrap().contains("Only your chat with the user"), "{result}");

    let from = c.mark();
    ask(&mut c, &id, &tool("message_agent", json!({ "to": "TEST-Other", "text": inner }))).await;
    c.wait_after(from, "the other mate's answer", |m| m["op"] == "event" && m["event"]["origin"]["kind"] == "agentReply").await;
    let refused = calls(&sb, "start_task").pop().unwrap();
    assert!(refused["isError"] == true && refused["text"].as_str().unwrap().contains("another agent waits"), "{refused}");
    d.stop();
}
