use std::collections::{hash_map::Entry, BTreeMap, HashMap};
use std::net::{IpAddr, SocketAddr};
use std::sync::Arc;
use std::time::Duration;

use axum::extract::{Request, State};
use axum::http::{header, HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Router;
use serde_json::json;

use crate::app::App;
use crate::previews::domain::address::{local_path, unescape};
use crate::previews::infra::listening::{listening, sockets, speaks_http, Listening, Owners};
use crate::previews::infra::previews::{COOKIE_FOR, OPEN};
use crate::previews::infra::proxy::{ask_for_plain_html, forward, framed_by, from_another_site, in_a_frame, inspectable};
use crate::shared::private_ids::internal;

const SCAN_EVERY: Duration = Duration::from_secs(3);

const INSPECT: &str = "/__crew/inspect.js";

const INSPECTOR: &str = include_str!("../infra/inspect.js");

pub async fn start(app: &Arc<App>, binds: &[IpAddr]) {
    if app.previews.names.is_none() {
        return;
    }
    let mut listeners = Vec::new();
    for ip in binds {
        let addr = SocketAddr::new(*ip, app.previews.own[1]);
        match tokio::net::TcpListener::bind(addr).await {
            Ok(listener) => listeners.push((addr, listener)),
            Err(e) => {
                eprintln!("yardd: dev servers cannot be served on {addr}: {e}; previews are off");
                app.previews.turn_off();
                return;
            }
        }
    }
    let router = Router::new().fallback(serve).with_state(app.clone());
    for (addr, listener) in listeners {
        eprintln!("yardd: dev servers on http://{addr}");
        let router = router.clone();
        tokio::spawn(async move { axum::serve(listener, router).await });
    }
    tokio::spawn(watch(app.clone()));
}

fn page(status: StatusCode, title: &str, text: &str, retry: bool) -> Response {
    let refresh = if retry { r#"<meta http-equiv="refresh" content="3">"# } else { "" };
    let html = format!(
        r#"<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">{refresh}<title>{title}</title><style>:root{{color-scheme:light dark}}body{{font:15px/1.5 system-ui;display:grid;place-content:center;min-height:100vh;margin:0;padding:0 24px;text-align:center}}h1{{font-size:18px;margin:0 0 6px}}p{{margin:0;opacity:.7}}</style><h1>{title}</h1><p>{text}</p></html>"#
    );
    (status, [(header::CONTENT_TYPE, "text/html; charset=utf-8"), (header::CACHE_CONTROL, "no-store")], html).into_response()
}

fn redirect(to: &str) -> Response {
    let Ok(to) = HeaderValue::from_str(to) else { return StatusCode::BAD_REQUEST.into_response() };
    (
        StatusCode::FOUND,
        [(header::LOCATION, to), (header::CACHE_CONTROL, HeaderValue::from_static("no-store")), (header::REFERRER_POLICY, HeaderValue::from_static("origin"))],
    )
        .into_response()
}

async fn serve(State(app): State<Arc<App>>, mut req: Request) -> Response {
    let previews = &app.previews;
    let (Some(names), Some(crew)) = (&previews.names, &previews.page) else { return StatusCode::NOT_FOUND.into_response() };
    let host = req.headers().get(header::HOST).and_then(|h| h.to_str().ok()).unwrap_or("");
    let Some(port) = names.port(host).filter(|p| previews.allowed(*p)) else {
        return page(StatusCode::NOT_FOUND, "Nothing here", "This address is not a dev server's.", false);
    };
    if from_another_site(req.headers(), &names.origin(port)) && !(req.method() == Method::GET && framed_by(req.headers(), crew)) {
        return (StatusCode::FORBIDDEN, "Another page may not use this dev server").into_response();
    }
    let path = req.uri().path_and_query().map_or("/", |p| p.as_str()).to_string();

    if req.uri().path() == OPEN {
        let query: HashMap<&str, &str> = req.uri().query().unwrap_or("").split('&').filter_map(|p| p.split_once('=')).collect();
        let to = unescape(query.get("to").unwrap_or(&"/"));
        let Some(token) = query.get("key").and_then(|k| previews.use_key(k, port)) else {
            return page(StatusCode::FORBIDDEN, "This link was already used", "Open the dev server from Crew again.", false);
        };
        tell(&app);
        let secure = if names.is_https() { "; Secure" } else { "" };
        let cookie = format!("{}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={}{secure}", names.cookie(), COOKIE_FOR.as_secs());
        let mut res = redirect(local_path(&to));
        if let Ok(v) = HeaderValue::from_str(&cookie) {
            res.headers_mut().insert(header::SET_COOKIE, v);
        }
        return res;
    }

    if !previews.signed_in(req.headers(), names.cookie(), port) {
        let accepts = req.headers().get(header::ACCEPT).and_then(|a| a.to_str().ok()).unwrap_or("");
        if req.method() == Method::GET && accepts.contains("text/html") {
            return redirect(&format!("{crew}/#/preview/{port}{path}"));
        }
        return (StatusCode::UNAUTHORIZED, "Open this dev server from Crew first").into_response();
    }
    let cut = previews.cut.subscribe();
    if !previews.signed_in(req.headers(), names.cookie(), port) {
        return (StatusCode::UNAUTHORIZED, "This dev server was closed").into_response();
    }
    if req.uri().path() == INSPECT {
        return ([(header::CONTENT_TYPE, "text/javascript; charset=utf-8"), (header::CACHE_CONTROL, "no-store")], INSPECTOR).into_response();
    }
    let framed = in_a_frame(req.headers());
    if framed {
        ask_for_plain_html(req.headers_mut());
    }
    let answered = match forward(req, names, port, &path, previews.pass_authorization, cut).await {
        Ok(res) if framed => inspectable(res, crew, INSPECT).await,
        other => other,
    };
    match answered {
        Ok(res) => res,
        Err(_) => page(StatusCode::BAD_GATEWAY, &format!("Nothing is running on port {port}"), "This page opens by itself once the dev server answers.", true),
    }
}

pub fn tell(app: &App) {
    app.broadcast(json!({ "op": "previews", "previews": app.previews.view() }));
}

async fn watch(app: Arc<App>) {
    let mut web: HashMap<(u16, u64), bool> = HashMap::new();
    loop {
        tokio::time::sleep(SCAN_EVERY).await;
        if app.tx.receiver_count() == 0 {
            continue;
        }
        let looking = app.clone();
        let Ok(listening) = tokio::task::spawn_blocking(move || find(&looking)).await else { continue };
        web.retain(|k, _| listening.iter().any(|l| (l.port, l.inode) == *k));
        let mut found: BTreeMap<u16, Vec<String>> = BTreeMap::new();
        for l in listening {
            let key = (l.port, l.inode);
            if let Entry::Vacant(unasked) = web.entry(key) {
                unasked.insert(speaks_http(l.port).await);
            }
            if web[&key] {
                let sessions = found.entry(l.port).or_default();
                sessions.extend(l.sessions);
                sessions.sort();
                sessions.dedup();
            }
        }
        let changed = {
            let mut now = app.previews.found.lock().unwrap();
            let changed = *now != found;
            *now = found;
            changed
        };
        if changed {
            tell(&app);
        }
    }
}

fn find(app: &App) -> Vec<Listening> {
    let sockets = sockets(|port| app.previews.allowed(port));
    if sockets.is_empty() {
        return Vec::new();
    }
    listening(&sockets, &owners(app))
}

fn owners(app: &App) -> Owners {
    let folders: Vec<(String, String)> = {
        let map = app.sessions.lock().unwrap();
        map.values().filter(|s| !s.meta.archived && !internal(&s.meta.id)).map(|s| (s.meta.id.clone(), s.meta.cwd.clone())).collect()
    };
    let mut processes: HashMap<u32, Vec<String>> = HashMap::new();
    let mut engines: Vec<u32> = vec![std::process::id()];
    for (sid, _) in &folders {
        for p in app.guard.procs(sid) {
            let Some(pid) = p["pid"].as_u64().map(|p| p as u32) else { continue };
            if p["engine"] == true {
                engines.push(pid);
            } else {
                processes.entry(pid).or_default().push(sid.clone());
            }
        }
    }
    Owners { folders, processes, engines }
}
