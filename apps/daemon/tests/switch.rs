mod common;

use common::*;
use serde_json::{json, Value};

fn inputs(sb: &Sandbox) -> Vec<String> {
    std::fs::read_to_string(sb.fake_state().join("turn-inputs.jsonl")).unwrap_or_default().lines().map(str::to_string).collect()
}

#[tokio::test]
async fn a_session_changes_engine_and_keeps_its_conversation() {
    let sb = Sandbox::new("switch");
    let daemon = sb.start();
    let mut c = daemon.client().await;
    c.wait_for("opencode models", |m| (m["op"] == "snapshot" || m["op"] == "models") && m["models"]["opencode"].as_array().is_some_and(|l| !l.is_empty()))
        .await;
    let opencode = json!({ "engine": "opencode", "model": "opencode/fake-free", "effort": "default" });
    let sid = c.create(&sb.folder("repo"), "remember TEST-blue", opencode).await;
    c.wait_turn_done(&sid, 0).await;
    c.wait_status(&sid, "idle").await;

    let from = c.mark();
    c.send(json!({ "op": "session.switch", "sessionId": sid, "engine": "codex", "model": "fake-fast", "effort": "low" })).await;
    let moved = c.wait_after(from, "the switched session", |m| m["op"] == "session" && m["session"]["engine"] == "codex").await;
    assert_eq!(moved["session"]["id"], sid.as_str());

    let next = c.next_seq(&sid);
    c.send(json!({ "op": "session.send", "sessionId": sid, "text": "which colour?" })).await;
    assert_eq!(c.wait_turn_done(&sid, next).await["status"], "completed");
    c.wait_status(&sid, "idle").await;
    let first = inputs(&sb).last().unwrap().clone();
    assert!(first.contains("TEST-blue") && first.contains("which colour?"), "{first}");

    let next = c.next_seq(&sid);
    c.send(json!({ "op": "session.send", "sessionId": sid, "text": "and again?" })).await;
    c.wait_turn_done(&sid, next).await;
    let second: Value = serde_json::from_str(inputs(&sb).last().unwrap()).unwrap();
    assert!(!second.to_string().contains("TEST-blue"), "{second}");

    c.wait_status(&sid, "idle").await;
    let next = c.next_seq(&sid);
    c.send(json!({ "op": "session.switch", "sessionId": sid, "engine": "codex", "model": "fake-fast", "effort": "high" })).await;
    c.wait_for("the effort", |m| m["op"] == "session" && m["session"]["effort"] == "high").await;
    assert_eq!(c.next_seq(&sid), next, "the same engine and account is not a switch");
}

#[tokio::test]
async fn a_new_account_still_gets_the_work_after_a_restart() {
    let sb = Sandbox::new("switch-account");
    let daemon = sb.start();
    let mut c = daemon.client().await;
    let first = json!({ "engine": "codex", "model": "fake-fast", "effort": "low" });
    let sid = c.create(&sb.folder("repo"), "remember TEST-green", first).await;
    c.wait_turn_done(&sid, 0).await;
    c.wait_status(&sid, "idle").await;

    c.send(json!({ "op": "account.add", "engine": "codex", "name": "Work" })).await;
    let accounts = c.wait_for("the new account", |m| m["op"] == "accounts" && m["accounts"].as_array().is_some_and(|l| !l.is_empty())).await;
    let account = accounts["accounts"][0]["id"].as_str().unwrap().to_string();

    let from = c.mark();
    c.send(json!({ "op": "session.switch", "sessionId": sid, "engine": "codex", "account": account, "model": "fake-fast", "effort": "low" })).await;
    c.wait_after(from, "the new account", |m| m["op"] == "session" && m["session"]["account"] == account.as_str()).await;
    daemon.stop();

    let daemon = sb.start();
    let mut c = daemon.client().await;
    let next = c.next_seq(&sid);
    c.send(json!({ "op": "session.send", "sessionId": sid, "text": "which colour?" })).await;
    assert_eq!(c.wait_turn_done(&sid, next).await["status"], "completed");
    let input = inputs(&sb).last().unwrap().clone();
    assert!(input.contains("TEST-green") && input.contains("which colour?"), "{input}");
}

#[tokio::test]
async fn a_message_from_another_window_right_after_a_switch_reaches_the_new_engine() {
    let sb = Sandbox::new("switch-two-windows");
    let daemon = sb.start();
    let mut c = daemon.client().await;
    let mut other = daemon.client().await;
    let first = json!({ "engine": "codex", "model": "fake-fast", "effort": "low" });
    let sid = c.create(&sb.folder("repo"), "remember TEST-red", first).await;
    c.wait_turn_done(&sid, 0).await;
    c.wait_status(&sid, "idle").await;
    c.send(json!({ "op": "account.add", "engine": "codex", "name": "Work" })).await;
    let accounts = c.wait_for("the new account", |m| m["op"] == "accounts" && m["accounts"].as_array().is_some_and(|l| !l.is_empty())).await;
    let account = accounts["accounts"][0]["id"].as_str().unwrap().to_string();

    let next = c.next_seq(&sid);
    let from = c.mark();
    c.send(json!({ "op": "session.switch", "sessionId": sid, "engine": "codex", "account": account, "model": "fake-fast", "effort": "low" })).await;
    c.wait_after(from, "the new account", |m| m["op"] == "session" && m["session"]["account"] == account.as_str()).await;
    other.send(json!({ "op": "session.send", "sessionId": sid, "text": "which colour?" })).await;
    assert_eq!(c.wait_turn_done(&sid, next).await["status"], "completed");
    let input = inputs(&sb).last().unwrap().clone();
    assert!(input.contains("TEST-red") && input.contains("which colour?"), "{input}");
}

#[tokio::test]
async fn the_summary_is_sent_again_when_the_new_engine_fails_its_first_turn() {
    let sb = Sandbox::new("switch-failed-turn");
    let daemon = sb.start();
    let mut c = daemon.client().await;
    c.wait_for("opencode models", |m| (m["op"] == "snapshot" || m["op"] == "models") && m["models"]["opencode"].as_array().is_some_and(|l| !l.is_empty()))
        .await;
    let opencode = json!({ "engine": "opencode", "model": "opencode/fake-free", "effort": "default" });
    let sid = c.create(&sb.folder("repo"), "remember TEST-amber", opencode).await;
    c.wait_turn_done(&sid, 0).await;
    c.wait_status(&sid, "idle").await;
    let from = c.mark();
    c.send(json!({ "op": "session.switch", "sessionId": sid, "engine": "codex", "model": "fake-fast", "effort": "low" })).await;
    c.wait_after(from, "the switched session", |m| m["op"] == "session" && m["session"]["engine"] == "codex").await;

    let next = c.next_seq(&sid);
    c.send(json!({ "op": "session.send", "sessionId": sid, "text": "[fail]" })).await;
    assert_eq!(c.wait_turn_done(&sid, next).await["status"], "failed");
    c.wait_status(&sid, "idle").await;

    let next = c.next_seq(&sid);
    c.send(json!({ "op": "session.send", "sessionId": sid, "text": "which colour?" })).await;
    assert_eq!(c.wait_turn_done(&sid, next).await["status"], "completed");
    let input = inputs(&sb).last().unwrap().clone();
    assert!(input.contains("TEST-amber") && input.contains("which colour?"), "{input}");
}

#[tokio::test]
async fn a_released_codex_thread_is_not_resumed_after_switching_away() {
    let sb = Sandbox::new("switch-released");
    let sidecar = fake_bin().join("yard-claude");
    let env = [("YARD_RELEASE_IDLE_MS", "400"), ("YARD_SIDECAR", sidecar.to_str().unwrap())];
    let daemon = sb.start_with(&env);
    let mut c = daemon.client().await;
    let first = json!({ "engine": "codex", "model": "fake-fast", "effort": "low" });
    let sid = c.create(&sb.folder("repo"), "TEST-hi", first).await;
    c.wait_turn_done(&sid, 0).await;
    let thread = sb.codex_log().lines().find_map(|l| l.strip_prefix("req turn/start ").map(|r| r.split(' ').next().unwrap().to_string())).unwrap();
    let deadline = std::time::Instant::now() + WAIT;
    while !sb.codex_log().contains(&format!("req thread/unsubscribe {thread}")) {
        assert!(std::time::Instant::now() < deadline, "the idle thread was not released");
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }

    let from = c.mark();
    c.send(json!({ "op": "session.switch", "sessionId": sid, "engine": "claude", "model": "claude-haiku-5-5", "effort": "low" })).await;
    c.wait_after(from, "the switched session", |m| m["op"] == "session" && m["session"]["engine"] == "claude").await;
    daemon.stop();

    let daemon = sb.start_with(&env);
    let mut c = daemon.client().await;
    let next = c.next_seq(&sid);
    c.send(json!({ "op": "session.send", "sessionId": sid, "text": "TEST-again" })).await;
    assert_eq!(c.wait_turn_done(&sid, next).await["status"], "completed");
    assert!(!sb.codex_log().contains(&format!("req thread/resume {thread}")), "{}", sb.codex_log());
}
