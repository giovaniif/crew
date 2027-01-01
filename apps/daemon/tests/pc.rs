mod common;

use std::io::{Read, Write};

use common::*;
use serde_json::{json, Value};

fn ask(port: u16, key: &str, msg: Value) -> tokio::task::JoinHandle<String> {
    let (key, body) = (key.to_string(), msg.to_string());
    tokio::task::spawn_blocking(move || {
        let mut s = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
        write!(
            s,
            "POST /pc-proxy?tool=figma HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer {key}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        )
        .unwrap();
        let mut out = String::new();
        s.read_to_string(&mut out).unwrap();
        out
    })
}

fn servers(sb: &Sandbox) -> Vec<Value> {
    let text = std::fs::read_to_string(sb.fake_state().join("thread-starts.jsonl")).unwrap_or_default();
    text.lines().map(|l| serde_json::from_str::<Value>(l).unwrap()["config"]["mcp_servers.pc-figma"].clone()).collect()
}

#[tokio::test]
async fn a_session_reaches_a_tool_on_the_pc_through_the_open_page() {
    let sb = Sandbox::new("pc");
    let daemon = sb.start();
    let mut script = daemon.client().await;
    script.send(json!({ "op": "pc.offer", "tools": ["figma"] })).await;
    let repo = sb.folder("repo");
    let without = script.create(&repo, "one", json!({})).await;
    script.wait_turn_done(&without, 0).await;
    assert!(servers(&sb)[0].is_null(), "only a page may offer tools");

    let mut pc = Client::page(daemon.port).await;
    pc.send(json!({ "op": "pc.offer", "tools": ["figma"] })).await;
    let sid = pc.create(&repo, "two", json!({})).await;
    pc.wait_turn_done(&sid, 0).await;
    let server = servers(&sb)[1].clone();
    assert_eq!(server["args"], json!(["mcp-proxy"]), "{server}");
    assert_eq!(server["env"]["YARD_CONNECTOR_URL"], format!("http://127.0.0.1:{}/pc-proxy?tool=figma", daemon.port));
    let key = server["env"]["YARD_CONNECTOR_KEY"].as_str().unwrap().to_string();

    let hello = ask(daemon.port, &key, json!({ "jsonrpc": "2.0", "id": 6, "method": "initialize", "params": {} }));
    let call = pc.wait_for("the handshake", |m| m["op"] == "pc.call").await;
    let welcome = json!({ "jsonrpc": "2.0", "id": 6, "result": { "protocolVersion": "2025-06-18" } });
    pc.send(json!({ "op": "pc.reply", "id": call["id"], "status": 200, "session": "abc", "messages": [welcome] })).await;
    assert!(hello.await.unwrap().contains("2025-06-18"));

    let from = pc.mark();
    let answered = ask(daemon.port, &key, json!({ "jsonrpc": "2.0", "id": 7, "method": "tools/list" }));
    let call = pc.wait_after(from, "the call", |m| m["op"] == "pc.call").await;
    assert_eq!((&call["session"], &call["version"]), (&json!("abc"), &json!("2025-06-18")));
    assert_eq!((&call["tool"], &call["body"]["method"]), (&json!("figma"), &json!("tools/list")));
    let reply = json!({ "jsonrpc": "2.0", "id": 7, "result": { "tools": [{ "name": "get_design" }] } });
    pc.send(json!({ "op": "pc.reply", "id": call["id"], "status": 200, "messages": [reply] })).await;
    let out = answered.await.unwrap();
    assert!(out.starts_with("HTTP/1.1 200") && out.contains("get_design"), "{out}");

    assert!(ask(daemon.port, "00ff", json!({})).await.unwrap().starts_with("HTTP/1.1 401"));
    drop(pc);
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    let gone = ask(daemon.port, &key, json!({ "jsonrpc": "2.0", "id": 8, "method": "tools/list" })).await.unwrap();
    assert!(gone.contains("your PC is not connected"), "{gone}");
}

#[tokio::test]
async fn a_claude_session_is_started_with_the_tools_on_the_pc() {
    let sb = Sandbox::new("pc-claude");
    let sidecar = sb.root.join("sidecar");
    let fake = fake_bin().join("claude");
    let script = format!("#!/bin/sh\nif [ $# -eq 0 ]; then exec cat >> \"$FAKE_CODEX_DIR/claude-start.jsonl\"; fi\nexec '{}' \"$@\"\n", fake.display());
    std::fs::write(&sidecar, script).unwrap();
    std::fs::set_permissions(&sidecar, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
    let daemon = sb.start_with(&[("YARD_SIDECAR", sidecar.to_str().unwrap())]);
    let mut pc = Client::page(daemon.port).await;
    pc.send(json!({ "op": "pc.offer", "tools": ["figma"] })).await;
    let sid = pc.create(&sb.folder("repo"), "hello", json!({ "engine": "claude", "model": "fake-claude" })).await;
    let begun = || {
        let sent = std::fs::read_to_string(sb.fake_state().join("claude-start.jsonl")).unwrap_or_default();
        sent.lines().filter_map(|l| serde_json::from_str::<Value>(l).ok()).find(|m| m["type"] == "start")
    };
    let deadline = std::time::Instant::now() + WAIT;
    while begun().is_none() {
        assert!(std::time::Instant::now() < deadline, "the sidecar of {sid} was never started");
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    let start = begun().unwrap();
    let server = &start["computer"]["pc-figma"];
    assert_eq!(server["env"]["YARD_CONNECTOR_URL"], format!("http://127.0.0.1:{}/pc-proxy?tool=figma", daemon.port), "{start}");
    let key = server["env"]["YARD_CONNECTOR_KEY"].as_str().unwrap();

    let answered = ask(daemon.port, key, json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" }));
    let call = pc.wait_for("the call", |m| m["op"] == "pc.call").await;
    let reply = json!({ "jsonrpc": "2.0", "id": 1, "result": { "tools": [] } });
    pc.send(json!({ "op": "pc.reply", "id": call["id"], "status": 200, "messages": [reply] })).await;
    assert!(answered.await.unwrap().starts_with("HTTP/1.1 200"));
}

#[tokio::test]
async fn a_tool_on_the_pc_is_reopened_after_yardd_restarts() {
    let sb = Sandbox::new("pc-restart");
    let daemon = sb.start();
    let mut pc = Client::page(daemon.port).await;
    pc.send(json!({ "op": "pc.offer", "tools": ["figma"] })).await;
    let sid = pc.create(&sb.folder("repo"), "one", json!({})).await;
    pc.wait_turn_done(&sid, 0).await;
    let key = servers(&sb)[0]["env"]["YARD_CONNECTOR_KEY"].as_str().unwrap().to_string();
    drop(pc);
    daemon.stop();

    let daemon = sb.start();
    let mut pc = Client::page(daemon.port).await;
    pc.send(json!({ "op": "pc.offer", "tools": ["figma"] })).await;
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    let answered = ask(daemon.port, &key, json!({ "jsonrpc": "2.0", "id": 7, "method": "tools/list" }));

    let opening = pc.wait_for("the reopening", |m| m["op"] == "pc.call").await;
    assert_eq!(opening["body"]["method"], "initialize", "{opening}");
    let welcome = json!({ "jsonrpc": "2.0", "id": "crew-reopen", "result": { "protocolVersion": "2025-06-18" } });
    let from = pc.mark();
    pc.send(json!({ "op": "pc.reply", "id": opening["id"], "status": 200, "session": "fresh", "messages": [welcome] })).await;
    let note = pc.wait_after(from, "the note", |m| m["op"] == "pc.call").await;
    assert_eq!(note["body"]["method"], "notifications/initialized");
    let from = pc.mark();
    pc.send(json!({ "op": "pc.reply", "id": note["id"], "status": 202, "messages": [] })).await;
    let call = pc.wait_after(from, "the call", |m| m["op"] == "pc.call").await;
    assert_eq!((&call["session"], &call["body"]["method"]), (&json!("fresh"), &json!("tools/list")));
    let reply = json!({ "jsonrpc": "2.0", "id": 7, "result": { "tools": [] } });
    pc.send(json!({ "op": "pc.reply", "id": call["id"], "status": 200, "messages": [reply] })).await;
    assert!(answered.await.unwrap().starts_with("HTTP/1.1 200"));
}
