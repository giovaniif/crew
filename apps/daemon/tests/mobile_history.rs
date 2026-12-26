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
