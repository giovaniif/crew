use std::borrow::Cow;
use std::collections::HashSet;
use std::io::Write;

use axum::extract::ws::Message;
use flate2::write::DeflateEncoder;
use flate2::Compression;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::shared::host_ref::SEP;

const PACK_FROM: usize = 1024;

const LONG_EVENT: usize = 4 * 1024;

const UNUSED: [&str; 3] = ["usage", "host", "mobile.status"];

#[derive(Default)]
pub struct Light {
    followed: HashSet<String>,
    current_hosts: HashSet<String>,
}

#[derive(Deserialize)]
struct Head<'a> {
    #[serde(borrow, default)]
    op: Cow<'a, str>,
    #[serde(borrow, default, rename = "sessionId")]
    session: Option<Cow<'a, str>>,
}

impl Light {
    pub fn heard(&mut self, msg: &Value) {
        let Some(sid) = msg["sessionId"].as_str() else { return };
        match msg["op"].as_str() {
            Some("session.open") if msg["follow"] == true => {
                self.followed.insert(sid.to_string());
            }
            Some("session.unfollow") => {
                self.followed.remove(sid);
            }
            _ => {}
        }
    }

    pub fn snapshot(&self, snapshot: Value) -> Message {
        pack(slim(snapshot).to_string())
    }

    pub fn frame(&mut self, text: String) -> Option<Message> {
        let Ok(head) = serde_json::from_str::<Head>(&text) else { return Some(pack(text)) };
        match head.op.as_ref() {
            "event" if !head.session.is_some_and(|sid| self.followed.contains(sid.as_ref())) => None,
            "event" if text.len() > LONG_EVENT && self.keeps_output(&text) => Some(pack(brief(&text).unwrap_or(text))),
            "host.snapshot" => Some(pack(self.host(&text).unwrap_or(text))),
            op if UNUSED.contains(&op) => None,
            _ => Some(pack(text)),
        }
    }

    fn keeps_output(&self, event: &str) -> bool {
        let head = serde_json::from_str::<Head>(event).ok();
        head.and_then(|h| h.session).is_some_and(|sid| sid.split_once(SEP).is_none_or(|(host, _)| self.current_hosts.contains(host)))
    }

    fn host(&mut self, text: &str) -> Option<String> {
        let mut snapshot: Value = serde_json::from_str(text).ok()?;
        let host = snapshot["hostId"].as_str()?.to_string();
        if snapshot["light"] == true {
            self.current_hosts.insert(host);
            return Some(slim(snapshot).to_string());
        }
        self.current_hosts.remove(&host);
        snapshot.as_object_mut()?.remove("usage");
        Some(snapshot.to_string())
    }
}

fn brief(text: &str) -> Option<String> {
    let mut msg: Value = serde_json::from_str(text).ok()?;
    msg["event"] = crate::sessions::history::brief_event(&msg["event"]);
    Some(msg.to_string())
}

fn slim(mut snapshot: Value) -> Value {
    if let Some(fields) = snapshot.as_object_mut() {
        fields.remove("usage");
    }
    let chats: HashSet<String> = snapshot["agents"].as_array().into_iter().flatten().filter_map(|a| a["chat"].as_str().map(str::to_string)).collect();
    if let Some(sessions) = snapshot["sessions"].as_array_mut() {
        let all = sessions.len();
        sessions.retain(|s| {
            s["archived"] != true || s["automation"].is_string() || s["agent"].is_string() || s["id"].as_str().is_some_and(|id| chats.contains(id))
        });
        let archived = all - sessions.len();
        snapshot["light"] = json!({ "archived": archived });
    }
    snapshot
}

fn pack(text: String) -> Message {
    if text.len() < PACK_FROM {
        return Message::Text(text);
    }
    let mut encoder = DeflateEncoder::new(Vec::with_capacity(text.len() / 4), Compression::fast());
    match encoder.write_all(text.as_bytes()).and_then(|()| encoder.finish()) {
        Ok(packed) => Message::Binary(packed),
        Err(_) => Message::Text(text),
    }
}

#[cfg(test)]
mod tests {
    use std::io::Read;

    use super::*;

    fn read(message: Message) -> Value {
        match message {
            Message::Text(text) => serde_json::from_str(&text).unwrap(),
            Message::Binary(bytes) => {
                let mut text = String::new();
                flate2::read::DeflateDecoder::new(&bytes[..]).read_to_string(&mut text).unwrap();
                serde_json::from_str(&text).unwrap()
            }
            other => panic!("unexpected {other:?}"),
        }
    }

    fn event(sid: &str, event: Value) -> String {
        json!({ "op": "event", "sessionId": sid, "seq": 3, "event": event }).to_string()
    }

    #[test]
    fn only_followed_conversations_stream() {
        let mut light = Light::default();
        let said = || event("a", json!({ "type": "assistant_delta", "text": "hi" }));
        assert!(light.frame(said()).is_none());
        light.heard(&json!({ "op": "session.open", "sessionId": "a" }));
        assert!(light.frame(said()).is_none());
        light.heard(&json!({ "op": "session.open", "sessionId": "a", "follow": true }));
        assert_eq!(read(light.frame(said()).unwrap())["event"]["text"], "hi");
        assert!(light.frame(event("b", json!({ "type": "note" }))).is_none());
        light.heard(&json!({ "op": "session.unfollow", "sessionId": "a" }));
        assert!(light.frame(said()).is_none());
    }

    #[test]
    fn long_live_output_is_previewed_and_other_news_passes() {
        let mut light = Light::default();
        light.heard(&json!({ "op": "session.open", "sessionId": "a", "follow": true }));
        let long = light.frame(event("a", json!({ "type": "tool_completed", "itemId": "t", "output": "x".repeat(90_000) }))).unwrap();
        let long = read(long);
        assert_eq!((long["event"]["clipped"].clone(), long["seq"].clone()), (json!(true), json!(3)));
        assert!(light.frame(json!({ "op": "usage", "usage": {} }).to_string()).is_none());
        assert_eq!(read(light.frame(json!({ "op": "session", "session": { "id": "b" } }).to_string()).unwrap())["op"], "session");
    }

    #[test]
    fn a_snapshot_leaves_finished_work_behind() {
        let session =
            |id: &str, archived: bool, automation: Value| json!({ "id": id, "archived": archived, "automation": automation, "cwd": "/work/".repeat(60) });
        let full = json!({
            "op": "snapshot", "usage": { "claude": {} }, "accounts": [], "hostName": "box",
            "agents": [{ "id": "g", "chat": "chat" }],
            "sessions": [session("open", false, Value::Null), session("old", true, Value::Null), session("run", true, json!("nightly")), session("chat", true, Value::Null)],
        });
        let sent = Light::default().snapshot(full.clone());
        assert!(matches!(&sent, Message::Binary(bytes) if bytes.len() < full.to_string().len() / 3));
        let sent = read(sent);
        let ids: Vec<&str> = sent["sessions"].as_array().unwrap().iter().filter_map(|s| s["id"].as_str()).collect();
        assert_eq!(ids, ["open", "run", "chat"]);
        assert_eq!(sent["light"], json!({ "archived": 1 }));
        assert_eq!(sent["hostName"], "box");
        assert!(sent.get("usage").is_none() && sent.get("accounts").is_some());
        let mut remote = json!({ "op": "host.snapshot", "hostId": "h", "light": true, "agents": [], "sessions": full["sessions"] });
        let mut light = Light::default();
        light.heard(&json!({ "op": "session.open", "sessionId": "h~a", "follow": true }));
        let mut seen = |remote: &Value| {
            let sessions = read(light.frame(remote.to_string()).unwrap())["sessions"].as_array().unwrap().len();
            let long = event("h~a", json!({ "type": "tool_completed", "output": "x".repeat(9_000) }));
            (sessions, read(light.frame(long).unwrap())["event"]["clipped"] == true)
        };
        assert_eq!(seen(&remote), (2, true));
        remote["light"] = Value::Null;
        assert_eq!(seen(&remote), (4, false), "an older host cannot send later what is left out now");
    }
}
