//! Design sub-sessions (docs/VISUAL_TOOLS.md, W1), end to end on the fake
//! Claude sidecar: a design session for a running session, its claude.ai
//! link, its frames captured as rounds, and which accounts can design.

mod common;

use std::{fs, time::Duration};

use common::*;
use serde_json::{json, Value};

fn design_of<'a>(m: &'a Value, sid: &str) -> Option<&'a Value> {
    (m["op"] == "session" && m["session"]["id"] == sid).then(|| &m["session"])
}

/// The last meta the client saw for a session.
fn last_meta(c: &Client, sid: &str) -> Value {
    c.log.iter().rev().find_map(|m| design_of(m, sid)).cloned().unwrap_or(Value::Null)
}

async fn ask(c: &mut Client, msg: Value, op: &str) -> Value {
    let from = c.mark();
    c.send(msg).await;
    c.wait_after(from, op, |m| m["op"] == op || (m["op"] == "error" && m["for"] == op)).await
}

/// A design session runs beside the session that asked for it: in its folder
/// (which it does not take), nested under it, on Claude with the artifact
/// tools on. Its link and frames reach the windows, each turn's frames are a
/// round of their own, and an earlier round still shows what it showed.
#[tokio::test]
async fn a_design_session_designs_beside_its_parent() {
    let sb = Sandbox::new("design-session");
    let sidecar = fake_bin().join("yard-claude");
    let d = sb.start_with(&[("YARD_SIDECAR", sidecar.to_str().unwrap())]);
    let mut c = d.client().await;
    let repo = sb.folder("TEST-app");

    // The parent is still at work when it asks.
    let parent = c.create(&repo, "TEST-billing [slow]", json!({})).await;
    let from = c.mark();
    c.send(json!({
        "op": "design.start", "sessionId": parent, "brief": "TEST-billing page, less cramped",
        "sizes": ["desktop", "iphone"], "directions": 1,
    }))
    .await;
    let created = c.wait_after(from, "the design session", |m| m["op"] == "created" || (m["op"] == "error" && m["for"] == "design.start")).await;
    let sid = created["sessionId"].as_str().unwrap_or_else(|| panic!("design.start failed: {created}")).to_string();
    c.wait_turn_done(&sid, 0).await;

    let frames = format!("{repo}/.crew/design/{sid}");
    let log = fs::read_to_string(sb.fake_state().join("sidecar.log")).unwrap();
    assert!(log.lines().any(|l| l.contains(&format!("design={frames}"))), "the sidecar starts in design mode: {log}");
    assert_eq!(fs::read_to_string(format!("{repo}/.crew/.gitignore")).unwrap(), "*\n", "`.crew` ignores itself");

    let one_round = |m: &Value| design_of(m, &sid).is_some_and(|s| s["design"]["rounds"].as_array().is_some_and(|r| r.len() == 1));
    c.wait_for("the first round", one_round).await;
    // The publish and the turn's end both look: one change makes one round.
    c.drain_for(Duration::from_millis(600)).await;
    let meta = last_meta(&c, &sid);
    assert_eq!(meta["kind"], "design");
    assert_eq!(meta["parent"], parent.as_str());
    assert_eq!(meta["engine"], "claude");
    assert_eq!(meta["model"], "claude-opus-5-5");
    assert_eq!(meta["cwd"], repo.as_str());
    assert_eq!(meta["permission"], "acceptEdits");
    assert_eq!(meta["title"], "TEST-billing page, less cramped: design");
    let design = &meta["design"];
    assert_eq!(design["url"], "https://claude.ai/artifact/TESTdesign1");
    assert_eq!(design["title"], "TEST-design");
    assert_eq!(design["expected"], 2);
    assert_eq!(design["rounds"].as_array().unwrap().len(), 1, "{design}");
    assert_eq!(design["rounds"][0]["round"], 1);
    assert_eq!(design["rounds"][0]["version"], "v1");
    let names: Vec<&str> = design["rounds"][0]["frames"].as_array().unwrap().iter().map(|f| f["name"].as_str().unwrap()).collect();
    assert_eq!(names, ["A-desktop.html", "A-iphone.html"]);

    // The brief reached the designer with what the parent asked for.
    let first = c.events(&sid).into_iter().find(|e| e["type"] == "user_message").unwrap();
    let text = first["text"].as_str().unwrap();
    assert!(text.starts_with("Design brief from the session \"TEST-billing [slow]\" (Codex)"), "{text}");
    assert!(text.contains("Sizes: desktop, iphone"), "{text}");
    // Each side links the other.
    assert!(c.events(&parent).iter().any(|e| e["type"] == "note" && e["session"] == sid.as_str()), "the parent hears of it");
    assert!(c.events(&sid).iter().any(|e| e["type"] == "note" && e["session"] == parent.as_str()));

    let r1 = ask(&mut c, json!({ "op": "design.frame", "sessionId": sid, "round": 1, "name": "A-iphone.html" }), "design.frame").await;
    assert!(r1["html"].as_str().unwrap().contains("A · iPhone · round 1"), "{r1}");

    // A second round overwrites the files; round 1 keeps what it was.
    let seq = c.next_seq(&sid);
    c.send(json!({ "op": "session.send", "sessionId": sid, "text": "TEST-make it calmer" })).await;
    c.wait_turn_done(&sid, seq).await;
    c.wait_for("the second round", |m| design_of(m, &sid).is_some_and(|s| s["design"]["rounds"].as_array().is_some_and(|r| r.len() == 2))).await;
    let r2 = ask(&mut c, json!({ "op": "design.frame", "sessionId": sid, "round": 2, "name": "A-iphone.html" }), "design.frame").await;
    assert!(r2["html"].as_str().unwrap().contains("round 2"), "{r2}");
    let r1 = ask(&mut c, json!({ "op": "design.frame", "sessionId": sid, "round": 1, "name": "A-iphone.html" }), "design.frame").await;
    assert!(r1["html"].as_str().unwrap().contains("round 1"), "{r1}");

    // Frames come only from a design session's own rounds.
    let out = ask(&mut c, json!({ "op": "design.frame", "sessionId": sid, "round": 1, "name": "../../design-accounts.json" }), "design.frame").await;
    assert_eq!(out["op"], "error", "{out}");
    let out = ask(&mut c, json!({ "op": "design.frame", "sessionId": parent, "round": 1, "name": "A-iphone.html" }), "design.frame").await;
    assert_eq!(out["op"], "error", "{out}");

    // The parent's turn ran on all along.
    assert_eq!(last_meta(&c, &parent)["status"], "running");
    c.send(json!({ "op": "session.interrupt", "sessionId": parent })).await;
}

/// Frames written without a publish are still captured when the turn ends.
#[tokio::test]
async fn frames_without_a_publish_are_captured_at_the_turns_end() {
    let sb = Sandbox::new("design-quiet");
    let sidecar = fake_bin().join("yard-claude");
    let d = sb.start_with(&[("YARD_SIDECAR", sidecar.to_str().unwrap())]);
    let mut c = d.client().await;
    let repo = sb.folder("TEST-app");
    let from = c.mark();
    c.send(json!({ "op": "design.start", "cwd": repo, "brief": "TEST-settings [design-quiet]" })).await;
    let created = c.wait_after(from, "the design session", |m| m["op"] == "created").await;
    let sid = created["sessionId"].as_str().unwrap().to_string();
    let meta = c
        .wait_for("a round", |m| design_of(m, &sid).is_some_and(|s| s["design"]["rounds"].as_array().is_some_and(|r| r.len() == 1)))
        .await;
    assert!(meta["session"]["design"]["version"].is_null(), "nothing was published: {meta}");
    assert!(meta["session"]["parent"].is_null());
}

/// Whether each account can design comes from its models read, with no
/// turn. The suggestion is the account last used for design in the repo,
/// and an account that cannot design is refused.
#[tokio::test]
async fn design_accounts_say_which_can_design_and_remember_the_choice() {
    let sb = Sandbox::new("design-accounts");
    let sidecar = fake_bin().join("yard-claude");
    let d = sb.start_with(&[("YARD_SIDECAR", sidecar.to_str().unwrap()), ("YARD_CLAUDE_MODELS_EVERY_MS", "600000")]);
    let mut c = d.client().await;
    let repo = sb.folder("TEST-app");

    let from = c.mark();
    c.send(json!({ "op": "account.add", "engine": "claude", "name": "TEST-Work" })).await;
    let accounts = c.wait_after(from, "the accounts list", |m| m["op"] == "accounts" && m["accounts"].as_array().is_some_and(|l| !l.is_empty())).await;
    let work = accounts["accounts"][0]["id"].as_str().unwrap().to_string();

    // Both accounts' reads land (the fake: Default can design, an added account cannot).
    let mut got = Value::Null;
    for _ in 0..50 {
        got = ask(&mut c, json!({ "op": "design.accounts", "cwd": repo }), "design.accounts").await;
        if got["accounts"].as_array().is_some_and(|l| l.iter().all(|a| !a["available"].is_null())) {
            break;
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    let rows = got["accounts"].as_array().unwrap();
    assert_eq!(rows.len(), 2, "{got}");
    assert_eq!(rows[0]["account"], "default");
    assert_eq!(rows[0]["name"], "Default");
    assert_eq!(rows[0]["available"], true);
    assert_eq!(rows[1]["account"], work.as_str());
    assert_eq!(rows[1]["name"], "TEST-Work");
    assert_eq!(rows[1]["available"], false);
    assert_eq!(got["suggested"], "default");
    assert!(got["last"].is_null());

    let out = ask(&mut c, json!({ "op": "design.start", "cwd": repo, "brief": "TEST-x", "account": work }), "design.start").await;
    assert_eq!(out["op"], "error");
    assert!(out["message"].as_str().unwrap().contains("TEST-Work cannot make Claude Design projects"), "{out}");

    let out = ask(&mut c, json!({ "op": "design.start", "cwd": repo, "brief": "TEST-x", "account": "default" }), "created").await;
    assert_eq!(out["op"], "created", "{out}");
    let got = ask(&mut c, json!({ "op": "design.accounts", "cwd": repo }), "design.accounts").await;
    assert_eq!(got["last"], "default", "{got}");
}
