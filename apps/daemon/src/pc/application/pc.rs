use std::{net::SocketAddr, sync::Arc, time::Duration};

use anyhow::{anyhow, bail, Result};
use axum::{
    extract::{ConnectInfo, Query, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde_json::{json, Value};
use tokio::sync::mpsc::UnboundedSender;

use crate::agents::agent_tools::Launch;
use crate::app::App;
use crate::connectors::held::{is_request, refusal};
use crate::pc::domain::pc::{offered, PREFIX};
use crate::pc::infra::pc::{Bridge, Link, Upstream};

const CALL_WAIT: Duration = Duration::from_secs(600);
const NOTE_WAIT: Duration = Duration::from_secs(15);

pub fn handle(app: &App, link: &Link, out: &UnboundedSender<String>, msg: &Value) -> bool {
    match msg["op"].as_str() {
        Some("pc.offer") => {
            let names = offered(msg["tools"].as_array().into_iter().flatten().filter_map(Value::as_str));
            app.pc.offer(link, names, out.clone());
        }
        Some("pc.reply") => {
            if let Some(id) = msg["id"].as_u64() {
                app.pc.answer(link, id, msg.clone());
            }
        }
        _ => return false,
    }
    true
}

pub fn is_server(name: &Value) -> bool {
    name.as_str().is_some_and(|n| n.starts_with(PREFIX))
}

pub fn allowed(app: &App, sid: &str) -> bool {
    let own = app
        .meta(sid)
        .is_some_and(|m| m.agent.is_none() && m.automation.is_none() && !m.answering.iter().any(|o| crate::sessions::origins::slack_permission(o).is_some()));
    own && !crate::shared::private_ids::internal(sid)
}

pub fn launches(app: &App, sid: &str) -> Vec<(String, Launch)> {
    let tools = app.pc.tools();
    if tools.is_empty() || !allowed(app, sid) {
        return Vec::new();
    }
    let Some(own) = crate::agents::agent_tools::launch(app, sid) else { return Vec::new() };
    let var = |name: &str| own.env.iter().find(|(n, _)| n == name).map(|(_, v)| v.clone());
    let (Some(url), Some(key)) = (var("YARD_TOOLS_URL"), var("YARD_TOOLS_KEY")) else { return Vec::new() };
    let Some(base) = url.strip_suffix("/agent-tools") else { return Vec::new() };
    tools
        .into_iter()
        .map(|tool| {
            let env = vec![("YARD_CONNECTOR_URL".into(), format!("{base}/pc-proxy?tool={tool}")), ("YARD_CONNECTOR_KEY".into(), key.clone())];
            (format!("{PREFIX}{tool}"), Launch { command: own.command.clone(), args: vec!["mcp-proxy".into()], env })
        })
        .collect()
}

struct Reply {
    status: u64,
    session: Option<String>,
    messages: Vec<Value>,
}

async fn call(app: &App, tool: &str, up: &Upstream, body: &Value) -> Result<Reply> {
    let wait = if is_request(body) { CALL_WAIT } else { NOTE_WAIT };
    let (id, answered) = app
        .pc
        .send(tool, |id| json!({ "op": "pc.call", "id": id, "tool": tool, "body": body, "session": up.session, "version": up.version }).to_string())
        .ok_or_else(|| anyhow!("your PC is not connected: open Crew on it"))?;
    let reply = tokio::time::timeout(wait, answered).await;
    app.pc.give_up(id);
    let reply = reply.map_err(|_| anyhow!("your PC did not answer in time"))?.map_err(|_| anyhow!("your PC disconnected"))?;
    if let Some(error) = reply["error"].as_str() {
        bail!("{error}");
    }
    Ok(Reply {
        status: reply["status"].as_u64().unwrap_or(0),
        session: reply["session"].as_str().map(str::to_string),
        messages: reply["messages"].as_array().cloned().unwrap_or_default(),
    })
}

fn answer_to<'a>(messages: &'a [Value], id: &Value) -> Option<&'a Value> {
    messages.iter().find(|m| &m["id"] == id && m.get("method").is_none())
}

fn succeeded(reply: &Reply) -> bool {
    (200..300).contains(&reply.status)
}

async fn open(app: &App, tool: &str, init: &Value) -> Result<(Option<Upstream>, Reply)> {
    let mut up = Upstream { init: Some(init.clone()), ..Default::default() };
    let reply = call(app, tool, &up, init).await?;
    up.session = reply.session.clone();
    let result = answer_to(&reply.messages, &init["id"]).and_then(|m| m.get("result"));
    up.version = result.and_then(|r| r["protocolVersion"].as_str()).map(str::to_string);
    let opened = succeeded(&reply) && result.is_some();
    Ok((opened.then_some(up), reply))
}

fn own_initialize() -> Value {
    let info = json!({ "name": "crew", "version": env!("CARGO_PKG_VERSION") });
    json!({ "jsonrpc": "2.0", "id": "crew-reopen", "method": "initialize", "params": { "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": info } })
}

fn initialized() -> Value {
    json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })
}

async fn reopen(app: &App, tool: &str, bridge: &Bridge, lost: &Upstream) -> Result<Upstream> {
    let _one = bridge.opening.lock().await;
    let now = bridge.upstream.lock().unwrap().clone();
    if now.init.is_some() && (lost.init.is_none() || now.session != lost.session) {
        return Ok(now);
    }
    let init = now.init.unwrap_or_else(own_initialize);
    let (fresh, reply) = open(app, tool, &init).await?;
    let Some(fresh) = fresh else { bail!("it did not open a session: it answered {}", reply.status) };
    call(app, tool, &fresh, &initialized()).await?;
    *bridge.upstream.lock().unwrap() = fresh.clone();
    Ok(fresh)
}

async fn end(app: &App, tool: &str, up: &Upstream) {
    if up.session.is_some() {
        let sent =
            app.pc.send(tool, |id| json!({ "op": "pc.call", "id": id, "tool": tool, "end": true, "session": up.session, "version": up.version }).to_string());
        if let Some((id, answered)) = sent {
            let _ = tokio::time::timeout(NOTE_WAIT, answered).await;
            app.pc.give_up(id);
        }
    }
}

async fn forward(app: &App, sid: &str, tool: &str, msg: &Value) -> Result<Vec<Value>> {
    let tools = app.pc.tools();
    anyhow::ensure!(tools.iter().any(|t| t == tool), if tools.is_empty() { "your PC is not connected" } else { "that tool is not open on your PC" });
    let bridge = app.pc.bridge(sid, tool);
    let reply = if msg["method"] == "initialize" {
        let (up, reply) = open(app, tool, msg).await?;
        if let Some(up) = up {
            *bridge.upstream.lock().unwrap() = up;
        }
        reply
    } else {
        let mut up = bridge.upstream.lock().unwrap().clone();
        if up.init.is_none() {
            up = reopen(app, tool, &bridge, &up).await?;
        }
        let mut reply = call(app, tool, &up, msg).await?;
        if reply.status == 404 && up.session.is_some() {
            up = reopen(app, tool, &bridge, &up).await?;
            reply = call(app, tool, &up, msg).await?;
        }
        reply
    };
    if !succeeded(&reply) {
        bail!("it answered {}", reply.status);
    }
    if is_request(msg) && answer_to(&reply.messages, &msg["id"]).is_none() {
        bail!("it ended its answer early");
    }
    Ok(reply.messages)
}

#[derive(serde::Deserialize)]
pub struct Which {
    tool: String,
}

pub async fn proxy(
    State(app): State<Arc<App>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Query(which): Query<Which>,
    headers: HeaderMap,
    Json(msg): Json<Value>,
) -> Response {
    let refuse = |code: StatusCode, why: &str| (code, Json(json!({ "error": why }))).into_response();
    if !peer.ip().to_canonical().is_loopback() || headers.contains_key("origin") {
        return refuse(StatusCode::FORBIDDEN, "PC tools answer only local processes");
    }
    let key = headers.get("authorization").and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("Bearer ")).unwrap_or("");
    let Some(sid) = (!key.is_empty()).then(|| app.tools.session(key)).flatten() else {
        return refuse(StatusCode::UNAUTHORIZED, "unknown key");
    };
    let answer = |messages: Vec<Value>| Json(json!({ "messages": messages })).into_response();
    if msg["crew"] == "close" {
        if let Some(bridge) = app.pc.forget(&sid, &which.tool) {
            let up = bridge.upstream.lock().unwrap().clone();
            end(&app, &which.tool, &up).await;
        }
        return answer(Vec::new());
    }
    let name = format!("{PREFIX}{}", which.tool);
    if !allowed(&app, &sid) {
        return answer(refusal(&msg, &format!("{name} is not available to this conversation.")));
    }
    match forward(&app, &sid, &which.tool, &msg).await {
        Ok(messages) => answer(messages),
        Err(e) => answer(refusal(&msg, &format!("{name} did not answer: {e:#}"))),
    }
}
