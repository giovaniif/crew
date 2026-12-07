//! A rejected five-hour turn resumes on the same account and transcript.
mod common;

use common::*;
use serde_json::json;

#[tokio::test]
async fn claude_five_hour_quota_resumes_only_when_requested_work_is_still_waiting() {
    let sb = Sandbox::new("claude-quota");
    let fixture = repo_root().join("crates/yardd/tests/fixtures/claude-quota");
    let d = sb.start_with(&[("YARD_SIDECAR", fixture.to_str().unwrap())]);
    let mut c = d.client().await;
    let setup = json!({ "engine": "claude", "model": "claude-haiku-5-5", "permission": "plan" });
    let resume = c.create(&sb.folder("resume"), "TEST-finish preparing the checklist", setup.clone()).await;
    let cancel = c.create(&sb.folder("cancel"), "TEST-should stay stopped", setup).await;
    c.wait_turn_done(&resume, 0).await;
    c.wait_turn_done(&cancel, 0).await;
    let wait = c.wait_for("the scheduled resume", |m| m["op"] == "session" && m["session"]["id"] == cancel && m["session"]["claudeResumeAt"].is_number()).await;
    assert_eq!(wait["session"]["status"], "idle");
    c.send(json!({ "op": "session.interrupt", "sessionId": cancel })).await;
    c.wait_for("cancelled resume", |m| m["op"] == "session" && m["session"]["id"] == cancel && m["session"]["lastTurn"] == "failed" && m["session"]["claudeResumeAt"].is_null()).await;
    let answer = c.wait_event(&resume, "assistant_message", 0).await;
    assert!(answer["text"].as_str().unwrap().contains("TEST-finish preparing the checklist"));
    c.send(json!({ "op": "session.open", "sessionId": cancel })).await;
    let history = c.wait_for("cancelled session history", |m| m["op"] == "history" && m["sessionId"] == cancel).await;
    assert_eq!(history["events"].as_array().unwrap().iter().filter(|e| e["type"] == "turn_started").count(), 1);
}

#[tokio::test]
async fn a_waiting_claude_session_resumes_after_restarting_yardd() {
    let sb = Sandbox::new("claude-quota-restart");
    let fixture = repo_root().join("crates/yardd/tests/fixtures/claude-quota");
    let env = [("YARD_SIDECAR", fixture.to_str().unwrap())];
    let first = sb.start_with(&env);
    let mut c = first.client().await;
    let id = c.create(
        &sb.folder("project"),
        "TEST-restart before resuming [limit-delay=5000]",
        json!({ "engine": "claude", "model": "claude-haiku-5-5" }),
    ).await;
    c.wait_for("the saved reset time", |m| m["op"] == "session" && m["session"]["id"] == id && m["session"]["claudeResumeAt"].is_number()).await;
    drop(c);
    first.stop_yardd();

    let second = sb.start_with(&env);
    let mut c = second.client().await;
    c.wait_for("the resumed answer", |m| m["op"] == "event" && m["sessionId"] == id &&
        m["event"]["type"] == "assistant_message" &&
        m["event"]["text"].as_str().is_some_and(|text| text.contains("TEST-restart before resuming"))).await;
}

#[tokio::test]
async fn handing_over_the_work_to_a_different_engine_cancels_the_resume() {
    let sb = Sandbox::new("claude-quota-handover");
    let fixture = repo_root().join("crates/yardd/tests/fixtures/claude-quota");
    let d = sb.start_with(&[("YARD_SIDECAR", fixture.to_str().unwrap())]);
    let mut c = d.client().await;
    let id = c.create(
        &sb.folder("project"),
        "TEST-continue in Codex [limit-delay=5000]",
        json!({ "engine": "claude", "model": "claude-haiku-5-5" }),
    ).await;
    c.wait_for("the saved reset time", |m| m["op"] == "session" && m["session"]["id"] == id && m["session"]["claudeResumeAt"].is_number()).await;
    c.send(json!({ "op": "session.handoff", "sessionId": id, "engine": "codex", "model": "fake-fast", "effort": "low" })).await;
    c.wait_for("the cancelled resume", |m| m["op"] == "session" && m["session"]["id"] == id && m["session"]["claudeResumeAt"].is_null()).await;
    let child = c.wait_for("the handover", |m| m["op"] == "created" && m["sessionId"] != id).await;
    c.wait_turn_done(child["sessionId"].as_str().unwrap(), 0).await;
}
