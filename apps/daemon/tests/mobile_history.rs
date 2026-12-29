mod common;
use common::*;
use serde_json::{json, Value};

#[tokio::test]
async fn mobile_history_keeps_absolute_offsets() {
    let sb = Sandbox::new("mobile-history");
    let d = sb.start();
    let mut c = d.client().await;
    let sid = c.create(&sb.folder("proj"), "TEST-first", json!({})).await;
    c.wait_turn_done(&sid, 0).await;
    let first = c.history(&sid).await;
    c.send(json!({ "op": "session.send", "sessionId": sid, "text": "TEST-second" })).await;
    c.wait_turn_done(&sid, first.len() as u64).await;
    let from = c.mark();
    c.send(json!({ "op": "session.open", "sessionId": sid, "recentTurns": 1 })).await;
    let tail = c.wait_after(from, "short history", |m| m["op"] == "history" && m["sessionId"] == sid).await;
    let all = c.history(&sid).await;
    let start = tail["startSeq"].as_u64().unwrap() as usize;
    assert!(start >= first.len());
    assert_eq!(tail["events"][0]["text"], "TEST-second");
    assert_eq!(tail["events"], json!(&all[start..]));
    assert_eq!(&all[..first.len()], &first[..]);
}

async fn open(phone: &mut Client, sid: &str, extra: Value) -> Value {
    let from = phone.mark();
    let mut msg = json!({ "op": "session.open", "sessionId": sid, "brief": true, "recentTurns": 8 });
    msg.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
    phone.send(msg).await;
    phone.wait_after(from, "history", |m| m["op"] == "history" && m["sessionId"] == sid).await
}

#[tokio::test]
async fn a_phone_catches_up_with_only_what_it_missed() {
    let sb = Sandbox::new("mobile-delta");
    let d = sb.start();
    let mut c = d.client().await;
    let sid = c.create(&sb.folder("proj"), "TEST-first", json!({})).await;
    c.wait_turn_done(&sid, 0).await;
    let mut phone = d.phone().await;
    let first = open(&mut phone, &sid, json!({ "follow": true })).await;
    let had = first["events"].as_array().unwrap().len();
    assert_eq!((first["startSeq"].clone(), first["since"].clone()), (json!(0), Value::Null));
    phone.send(json!({ "op": "session.unfollow", "sessionId": sid })).await;
    phone.send(json!({ "op": "session.archived", "ref": "heard" })).await;
    phone.wait_after(0, "the host heard the unfollow", |m| m["ref"] == "heard").await;

    c.send(json!({ "op": "session.send", "sessionId": sid, "text": "TEST-second" })).await;
    c.wait_turn_done(&sid, had as u64).await;
    let fresh = open(&mut phone, &sid, json!({ "since": had, "epoch": first["epoch"] })).await;
    assert_eq!((fresh["since"].clone(), fresh["startSeq"].clone()), (json!(had), json!(had)));
    assert_eq!(fresh["events"][0]["text"], "TEST-second");
    assert!(!phone.log.iter().any(|m| m["op"] == "event"), "an unfollowed conversation stays quiet");

    let latest = open(&mut phone, &sid, json!({ "recentTurns": 1 })).await;
    assert_eq!(latest["startSeq"], json!(had));
    let older = open(&mut phone, &sid, json!({ "recentTurns": 1, "before": had })).await;
    assert_eq!((older["before"].clone(), older["startSeq"].clone()), (json!(had), json!(0)));
    assert_eq!(older["events"], first["events"]);
    drop(phone);
    drop(c);
    d.stop();

    let d = sb.start();
    let mut phone = d.phone().await;
    let after = open(&mut phone, &sid, json!({ "since": had, "epoch": first["epoch"] })).await;
    assert_ne!(after["epoch"], first["epoch"]);
    assert_eq!((after["since"].clone(), after["startSeq"].clone()), (Value::Null, json!(0)), "a restarted yardd counts again");
}

#[tokio::test]
async fn a_phone_hears_the_conversation_it_reads_and_the_state_of_the_rest() {
    let sb = Sandbox::new("mobile-follow");
    let d = sb.start();
    let mut c = d.client().await;
    let read = c.create(&sb.folder("read"), "TEST-read", json!({})).await;
    let other = c.create(&sb.folder("other"), "TEST-other", json!({})).await;
    c.wait_turn_done(&read, 0).await;
    c.wait_turn_done(&other, 0).await;
    let mut phone = d.phone().await;
    open(&mut phone, &read, json!({ "follow": true })).await;
    for sid in [&other, &read] {
        let from = c.next_seq(sid);
        c.send(json!({ "op": "session.send", "sessionId": sid, "text": "TEST-more" })).await;
        c.wait_turn_done(sid, from).await;
    }
    phone.wait_event(&read, "turn_completed", 0).await;
    assert!(phone.events(&other).is_empty());
    assert!(phone.statuses(&other).contains(&"running".to_string()));
}

#[tokio::test]
async fn a_phone_asks_for_archived_sessions_and_full_output() {
    let sb = Sandbox::new("mobile-archive");
    let d = sb.start();
    let mut c = d.client().await;
    let sid = c.create(&sb.folder("proj"), "TEST-old", json!({})).await;
    c.wait_turn_done(&sid, 0).await;
    c.send(json!({ "op": "session.update", "sessionId": sid, "archived": true })).await;
    c.wait_for("archived", |m| m["op"] == "session" && m["session"]["archived"] == true).await;
    let mut phone = d.phone().await;
    let snapshot = phone.wait_for("snapshot", |m| m["op"] == "snapshot").await;
    assert_eq!((snapshot["sessions"].clone(), snapshot["light"]["archived"].clone()), (json!([]), json!(1)));
    phone.send(json!({ "op": "session.archived", "ref": "r1" })).await;
    let archived = phone.wait_for("archive", |m| m["op"] == "session.archived").await;
    assert_eq!((archived["ref"].clone(), archived["sessions"][0]["id"].clone()), (json!("r1"), json!(sid)));
    let from = phone.mark();
    phone.send(json!({ "op": "tool.output", "ref": "r2", "sessionId": sid, "itemId": "gone" })).await;
    assert_eq!(phone.wait_error(from, "tool.output").await, "this output is no longer here");
    let ran = c.create(&sb.folder("proj"), "[tail] TEST-run", json!({})).await;
    let item = c.wait_event(&ran, "tool_completed", 0).await["itemId"].clone();
    phone.send(json!({ "op": "tool.output", "ref": "r3", "sessionId": ran, "itemId": item })).await;
    let whole = phone.wait_for("output", |m| m["op"] == "tool.output").await;
    assert_eq!((whole["ref"].clone(), whole["output"].clone()), (json!("r3"), json!("tail\n")));
}

#[tokio::test]
async fn a_reply_sent_from_an_alert_is_confirmed() {
    let sb = Sandbox::new("mobile-took");
    let d = sb.start();
    let mut c = d.client().await;
    let sid = c.create(&sb.folder("proj"), "TEST-first", json!({})).await;
    c.wait_turn_done(&sid, 0).await;
    let mut phone = d.phone().await;
    phone.send(json!({ "op": "session.send", "sessionId": sid, "text": "TEST-second", "ref": "a" })).await;
    let took = phone.wait_after(0, "confirmation", |m| m["ref"] == "a").await;
    assert_eq!((took["op"].clone(), took["sessionId"].clone()), (json!("session.took"), json!(sid)));
    phone.send(json!({ "op": "session.approve", "sessionId": sid, "requestId": "gone", "decision": "allow", "ref": "b" })).await;
    let refused = phone.wait_after(0, "refusal", |m| m["ref"] == "b").await;
    assert_eq!(refused["op"], "error");
}

#[tokio::test]
async fn a_message_sent_again_after_a_drop_arrives_once() {
    let sb = Sandbox::new("mobile-again");
    let d = sb.start();
    let mut c = d.client().await;
    let sid = c.create(&sb.folder("proj"), "TEST-first", json!({})).await;
    c.wait_turn_done(&sid, 0).await;
    let from = c.next_seq(&sid);
    let send = json!({ "op": "session.send", "sessionId": sid, "text": "TEST-once", "message": "5b0f7a52-7c5e-4d8e-9d8e-1d8a6c1f2b3a", "ref": "a" });
    for _ in 0..2 {
        let mut phone = d.phone().await;
        phone.send(send.clone()).await;
        let took = phone.wait_after(0, "confirmation", |m| m["ref"] == "a").await;
        assert_eq!(took["op"], "session.took");
    }
    c.wait_turn_done(&sid, from).await;
    let mut phone = d.phone().await;
    let all = open(&mut phone, &sid, json!({})).await;
    let said = all["events"].as_array().unwrap().iter().filter(|e| e["text"] == "TEST-once").count();
    assert_eq!(said, 1);
}

#[tokio::test]
async fn an_old_alert_cannot_allow_another_command() {
    let sb = Sandbox::new("mobile-seal");
    let d = sb.start();
    let mut c = d.client().await;
    let sid = c.create(&sb.folder("proj"), "[cmd] TEST-run", json!({})).await;
    let ask = c.wait_event(&sid, "approval_request", 0).await;
    let mut phone = d.phone().await;
    let answer = |seal: String, r: &str| json!({ "op": "session.approve", "sessionId": sid, "requestId": ask["requestId"], "decision": "allow", "seal": seal, "ref": r });
    let (title, at) = (ask["title"].as_str().unwrap(), ask["at"].as_u64().unwrap());
    let id = ask["requestId"].as_str().unwrap();
    for (n, old) in [seal(id, at, "another command"), seal(id, at - 1, title)].into_iter().enumerate() {
        let r = format!("old{n}");
        phone.send(answer(old, &r)).await;
        let refused = phone.wait_after(0, "refusal", |m| m["ref"] == r).await;
        assert!(refused["message"].as_str().unwrap().contains("no longer waiting"), "{refused}");
    }
    phone.send(answer(seal(id, at, title), "b")).await;
    assert_eq!(phone.wait_after(0, "confirmation", |m| m["ref"] == "b").await["op"], "session.took");
    c.wait_event(&sid, "approval_resolved", 0).await;
}

fn seal(request: &str, at: u64, command: &str) -> String {
    use base64::Engine;
    let text = format!("{request}\n{at}\n{command}");
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(ring::digest::digest(&ring::digest::SHA256, text.as_bytes()))
}

#[tokio::test]
async fn a_desktop_that_kept_a_conversation_gets_whole_events_it_missed() {
    let sb = Sandbox::new("desktop-delta");
    let d = sb.start();
    let mut c = d.client().await;
    let sid = c.create(&sb.folder("proj"), "TEST-first", json!({})).await;
    c.wait_turn_done(&sid, 0).await;
    let mut ask = async |extra: Value| {
        let from = c.mark();
        let mut msg = json!({ "op": "session.open", "sessionId": sid });
        msg.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
        c.send(msg).await;
        c.wait_after(from, "history", |m| m["op"] == "history" && m["sessionId"] == sid).await
    };
    let whole = ask(json!({})).await;
    let events = whole["events"].as_array().unwrap().clone();
    assert_eq!(whole["since"], Value::Null);
    let missed = ask(json!({ "since": 2, "epoch": whole["epoch"] })).await;
    assert_eq!((missed["since"].clone(), missed["events"].clone()), (json!(2), json!(&events[2..])));
    let nothing = ask(json!({ "since": events.len(), "epoch": whole["epoch"] })).await;
    assert_eq!((nothing["since"].clone(), nothing["events"].clone()), (json!(events.len()), json!([])));
    for wrong in [json!({ "since": 2, "epoch": "another" }), json!({ "since": 2 }), json!({ "since": events.len() + 1, "epoch": whole["epoch"] })] {
        let all = ask(wrong).await;
        assert_eq!((all["since"].clone(), all["events"].clone()), (Value::Null, whole["events"].clone()));
    }
}
