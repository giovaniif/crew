use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{bail, Context, Result};
use axum::body::Bytes;
use axum::extract::ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade};
use axum::extract::{ConnectInfo, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use base64::Engine as _;
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::watch;
use tokio_tungstenite::tungstenite::{Message as Cdp, Message as Far};

use crate::agents::agent_tools::Launch;
use crate::app::App;
use crate::computer::domain::lease::{Lease, Owner};
use crate::computer::domain::screen::{act, definitions};
use crate::computer::infra::desktop::{missing, Chrome};
use crate::computer::infra::programs::playwright;
use crate::platform::clock::now_ms;
use crate::platform::web_origins::origin_ok;
use crate::shared::computer_servers::{BROWSER, SCREEN};
use crate::shared::text::one_line;

const OWNER_IS_HERE: &str = "The owner is using the computer right now. Wait for them to finish, or end your turn and say what you still need to do";

const PING_EVERY: Duration = Duration::from_secs(20);

const PAGE_GONE_AFTER: Duration = Duration::from_secs(60);

const CLOSE_REASON_BYTES: usize = 120;

const CDP_MESSAGE_BYTES: usize = 256 << 20;

fn current_turn(app: &App, sid: &str) -> Option<u64> {
    app.meta(sid).filter(|m| m.status != "idle").map(|m| m.turn_ended_at.unwrap_or(0))
}

fn take(app: &App, sid: &str) -> Result<watch::Receiver<Owner>> {
    let mut owner = app.computer.owner.subscribe();
    if owner.borrow_and_update().pages > 0 {
        bail!(OWNER_IS_HERE);
    }
    let turn = current_turn(app, sid);
    let now = now_ms();
    let mut lease = app.computer.lease.lock().unwrap();
    if let Some(held) = lease.as_ref().filter(|l| l.blocks(sid, current_turn(app, &l.sid), now)) {
        let title = app.meta(&held.sid).map(|m| m.title).unwrap_or_default();
        bail!("Another session is using the computer (\"{}\"). Try again later", one_line(&title, 60));
    }
    *lease = Some(Lease { sid: sid.to_string(), turn, used_at: now });
    Ok(owner)
}

fn holds(app: &App, sid: &str) -> bool {
    let turn = current_turn(app, sid);
    app.computer.owner.borrow().pages == 0 && app.computer.lease.lock().unwrap().as_ref().is_some_and(|l| l.is_held_by(sid, turn))
}

struct Control(Arc<App>);

impl Control {
    fn start(app: &Arc<App>) -> Control {
        app.computer.owner.send_modify(|o| o.pages += 1);
        Control(app.clone())
    }
}

impl Drop for Control {
    fn drop(&mut self) {
        self.0.computer.owner.send_modify(|o| o.pages -= 1);
    }
}

pub fn launches(app: &App, sid: &str) -> Vec<(&'static str, Launch)> {
    if !in_scope(app, sid) || !missing().is_empty() {
        return vec![];
    }
    let (Some(base), Some(mut tools), Some(playwright)) = (app.computer.base(), crate::agents::agent_tools::launch(app, sid), playwright()) else {
        return vec![];
    };
    let mut key = String::new();
    for (name, value) in &mut tools.env {
        match name.as_str() {
            "YARD_TOOLS_URL" => *value = format!("http://{base}/computer/tools"),
            _ => key = value.clone(),
        }
    }
    let browser = Launch {
        command: playwright.display().to_string(),
        args: vec![],
        env: vec![("PLAYWRIGHT_MCP_CDP_ENDPOINT".into(), format!("ws://{base}/computer/cdp?key={key}"))],
    };
    vec![(SCREEN, tools), (BROWSER, browser)]
}

fn in_scope(app: &App, sid: &str) -> bool {
    match crate::connectors::scope::of_session(app, sid) {
        Some(scope) => scope.allows(SCREEN),
        None => app.meta(sid).is_some_and(|m| m.agent.is_none() && m.automation.is_none()),
    }
}

pub fn allowed(app: &App, sid: &str) -> bool {
    let answers_a_teammate = app.meta(sid).is_some_and(|m| m.answering.iter().any(|o| crate::sessions::origins::slack_permission(o).is_some()));
    crate::agents::agent_tools::served(app, sid) && in_scope(app, sid) && !answers_a_teammate
}

fn session(app: &App, headers: &HeaderMap, peer: SocketAddr, key: &str) -> Option<String> {
    if headers.contains_key("origin") || !peer.ip().to_canonical().is_loopback() || key.is_empty() {
        return None;
    }
    app.tools.session(key).filter(|sid| allowed(app, sid))
}

#[derive(serde::Deserialize)]
pub struct Access {
    #[serde(default)]
    key: String,
    #[serde(default)]
    control: bool,
    #[serde(default)]
    host: String,
}

async fn refuse(client: &mut WebSocket, e: &anyhow::Error) {
    let mut reason = e.to_string();
    while reason.len() > CLOSE_REASON_BYTES {
        reason.pop();
    }
    let _ = client.send(Message::Close(Some(CloseFrame { code: 1011, reason: reason.into() }))).await;
}

pub async fn screen(ws: WebSocketUpgrade, headers: HeaderMap, Query(access): Query<Access>, State(app): State<Arc<App>>) -> Response {
    if !headers.contains_key("origin") || !origin_ok(&headers, app.port) {
        return (StatusCode::FORBIDDEN, "not allowed").into_response();
    }
    if !matches!(access.host.as_str(), "" | "local") {
        return ws.on_upgrade(move |client| another_hosts_screen(client, app, access));
    }
    ws.on_upgrade(move |mut client| async move {
        let vnc = match app.computer.vnc().await {
            Ok(vnc) => vnc,
            Err(e) => return refuse(&mut client, &e).await,
        };
        let control = access.control.then(|| Control::start(&app));
        if control.is_some() {
            app.computer.settled().await;
        }
        let (mut from_vnc, mut to_vnc) = vnc.into_split();
        let (mut to_client, mut from_client) = client.split();
        let up = async {
            while let Ok(Some(Ok(msg))) = tokio::time::timeout(PAGE_GONE_AFTER, from_client.next()).await {
                match msg {
                    Message::Binary(b) if to_vnc.write_all(&b).await.is_err() => break,
                    Message::Close(_) => break,
                    _ => {}
                }
            }
        };
        let down = async {
            let mut chunk = vec![0u8; 64 * 1024];
            let mut ping = tokio::time::interval(PING_EVERY);
            loop {
                let msg = tokio::select! {
                    n = from_vnc.read(&mut chunk) => match n {
                        Ok(n @ 1..) => Message::Binary(chunk[..n].to_vec()),
                        _ => break,
                    },
                    _ = ping.tick() => Message::Ping(vec![]),
                };
                if !matches!(tokio::time::timeout(PING_EVERY, to_client.send(msg)).await, Ok(Ok(()))) {
                    break;
                }
            }
        };
        tokio::select! { _ = up => {} _ = down => {} }
    })
}

async fn another_hosts_screen(mut client: WebSocket, app: Arc<App>, access: Access) {
    let far = match crate::hosts::remote::screen(&app, &access.host, access.control).await {
        Ok(far) => far,
        Err(e) => return refuse(&mut client, &e).await,
    };
    let (mut to_far, mut from_far) = far.split();
    let (mut to_client, mut from_client) = client.split();
    let up = async {
        while let Ok(Some(Ok(msg))) = tokio::time::timeout(PAGE_GONE_AFTER, from_client.next()).await {
            match msg {
                Message::Binary(b) => {
                    if to_far.send(Far::Binary(b)).await.is_err() {
                        break;
                    }
                }
                Message::Close(_) => break,
                _ => {}
            }
        }
    };
    let down = async {
        let mut ping = tokio::time::interval(PING_EVERY);
        let mut heard = tokio::time::Instant::now();
        loop {
            let msg = tokio::select! {
                msg = from_far.next() => {
                    heard = tokio::time::Instant::now();
                    match msg {
                        Some(Ok(Far::Binary(b))) => Message::Binary(b),
                        Some(Ok(Far::Close(why))) => Message::Close(why.map(|f| CloseFrame { code: f.code.into(), reason: f.reason })),
                        Some(Ok(_)) => continue,
                        _ => break,
                    }
                }
                _ = ping.tick() => {
                    if heard.elapsed() > PAGE_GONE_AFTER {
                        break;
                    }
                    Message::Ping(vec![])
                }
            };
            let last = matches!(msg, Message::Close(_));
            if !matches!(tokio::time::timeout(PING_EVERY, to_client.send(msg)).await, Ok(Ok(()))) || last {
                break;
            }
        }
    };
    tokio::select! { _ = up => {} _ = down => {} }
}

async fn open_browser(app: &Arc<App>) -> Result<Chrome> {
    let app = app.clone();
    tokio::spawn(async move { app.computer.browser().await }).await?
}

pub async fn cdp(
    ws: WebSocketUpgrade,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Query(access): Query<Access>,
    State(app): State<Arc<App>>,
) -> Response {
    let Some(sid) = session(&app, &headers, peer, &access.key) else {
        return (StatusCode::FORBIDDEN, "not allowed").into_response();
    };
    ws.max_message_size(CDP_MESSAGE_BYTES).max_frame_size(CDP_MESSAGE_BYTES).on_upgrade(move |mut client| async move {
        let mut owner = match take(&app, &sid) {
            Ok(owner) => owner,
            Err(e) => return refuse(&mut client, &e).await,
        };
        let chrome = tokio::select! {
            biased;
            _ = owner.changed() => Err(anyhow::anyhow!(OWNER_IS_HERE)),
            chrome = open_browser(&app) => chrome,
        };
        let chrome = match chrome {
            Ok(chrome) => chrome,
            Err(e) => return refuse(&mut client, &e).await,
        };
        let (mut to_chrome, mut from_chrome) = chrome.split();
        let (mut to_client, mut from_client) = client.split();
        let may_go_on = || session(&app, &headers, peer, &access.key).is_some();
        let up = async {
            while let Some(Ok(msg)) = from_client.next().await {
                let sent = match msg {
                    Message::Text(_) if !may_go_on() || take(&app, &sid).is_err() => break,
                    Message::Text(t) => to_chrome.send(Cdp::Text(t)).await,
                    Message::Close(_) => break,
                    _ => Ok(()),
                };
                if sent.is_err() {
                    break;
                }
            }
        };
        let down = async {
            while let Some(Ok(msg)) = from_chrome.next().await {
                let sent = match msg {
                    Cdp::Text(_) if !may_go_on() || !holds(&app, &sid) => break,
                    Cdp::Text(t) => to_client.send(Message::Text(t)).await,
                    Cdp::Close(_) => break,
                    _ => Ok(()),
                };
                if sent.is_err() {
                    break;
                }
            }
        };
        tokio::select! { biased; _ = owner.changed() => {} _ = up => {} _ = down => {} }
        let _ = to_client.close().await;
    })
}

pub async fn tools(State(app): State<Arc<App>>, ConnectInfo(peer): ConnectInfo<SocketAddr>, headers: HeaderMap, body: Bytes) -> Response {
    let key = headers.get("authorization").and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("Bearer ")).unwrap_or("");
    let Some(sid) = session(&app, &headers, peer, key) else {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "this conversation may not use the computer" }))).into_response();
    };
    let Ok(req) = serde_json::from_slice::<Value>(&body) else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "expected JSON" }))).into_response();
    };
    if req["method"] != "tools/call" {
        return Json(json!({ "tools": definitions() })).into_response();
    }
    let done = call_unless_taken_over(&app, &sid, req["params"]["name"].as_str().unwrap_or(""), &req["params"]["arguments"]).await;
    Json(match done {
        Ok(jpeg) => json!({ "content": [{ "type": "image", "mimeType": "image/jpeg", "data": base64::engine::general_purpose::STANDARD.encode(jpeg) }] }),
        Err(e) => json!({ "content": [{ "type": "text", "text": format!("{e:#}") }], "isError": true }),
    })
    .into_response()
}

async fn call_unless_taken_over(app: &Arc<App>, sid: &str, name: &str, args: &Value) -> Result<Vec<u8>> {
    let mut owner = take(app, sid)?;
    let done = tokio::select! {
        biased;
        _ = owner.changed() => None,
        done = call(app, name, args) => Some(done),
    };
    match done {
        Some(done) if !owner.has_changed().unwrap_or(true) => done,
        _ => bail!(OWNER_IS_HERE),
    }
}

async fn call(app: &Arc<App>, name: &str, args: &Value) -> Result<Vec<u8>> {
    match name {
        "screenshot" => {}
        "wait" => tokio::time::sleep(Duration::from_secs(args["seconds"].as_u64().unwrap_or(1).clamp(1, 30))).await,
        "open" if args["app"] == "browser" => {
            drop(open_browser(app).await?);
            tokio::time::sleep(Duration::from_secs(1)).await;
        }
        "open" => app.computer.open(args["app"].as_str().context("missing `app`")?).await?,
        _ => app.computer.act(act(name, args)?).await?,
    }
    app.computer.picture().await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn app_with(dir: &std::path::Path) -> Arc<App> {
        let (store, _) = crate::sessions::store::open(dir).unwrap();
        Arc::new(App::new(dir.to_owned(), 0, store, dir))
    }

    #[tokio::test]
    async fn the_owner_taking_control_ends_a_call_in_progress_even_after_letting_go() {
        let dir = std::env::temp_dir().join(format!("crew-computer-takeover-{}", std::process::id()));
        let app = app_with(&dir);
        let calling = app.clone();
        let call = tokio::spawn(async move { call_unless_taken_over(&calling, "s1", "wait", &json!({ "seconds": 30 })).await });
        while app.computer.lease.lock().unwrap().is_none() {
            tokio::task::yield_now().await;
        }
        assert!(holds(&app, "s1"));
        let control = Control::start(&app);
        assert!(!holds(&app, "s1"));
        assert!(take(&app, "s1").is_err());
        drop(control);
        let ended = tokio::time::timeout(Duration::from_secs(5), call).await.expect("ended at once").unwrap();
        assert!(ended.unwrap_err().to_string().contains("owner is using the computer"));
        assert!(take(&app, "s1").is_ok());
        let _ = std::fs::remove_dir_all(dir);
    }
}
