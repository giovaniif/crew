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
