//! Dev servers on this machine, opened from the owner's own browser.
//!
//! A server an agent starts listens on this machine's `localhost`, which is
//! not the reader's when Crew runs elsewhere. With `YARD_PREVIEW_URL` (such as
//! `https://crew-{port}.example.com`) yardd answers on a second port of its
//! own, `YARD_PREVIEW_PORT`, and passes what arrives for one of those names to
//! that port on loopback, WebSockets (hot reload) included. The reverse proxy
//! sends those names there and nowhere else: this listener has no other route,
//! so nothing on it can drive agents.
//!
//! Who may look: the names are public, so each needs a cookie. A visitor
//! without one is sent to Crew's page, behind whatever sign-in guards it,
//! which asks yardd for a key over its WebSocket (`preview.open`). The key
//! works once, for one port and one minute, and becomes a cookie for that name
//! alone. Cookies live in memory: after a restart the same round trip renews
//! them unseen.
//!
//! The owner sees which are open and closes them (`preview.close`): every
//! browser is let out, connections in progress are cut, and the port stays
//! shut, to a signed-in browser too, until it is opened again on purpose.
//!
//! The dev server is told it is being asked for `localhost:<port>`, in `Host`
//! and in `Origin`, since Vite, Next and others refuse names they do not know.
//! `Origin` is changed only when it is the preview's own page, so the server
//! still sees, and can refuse, any other site.

use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr},
    path::Path,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use anyhow::{bail, ensure, Context, Result};
use axum::{
    body::Body,
    extract::{Request, State},
    http::{header, HeaderMap, HeaderName, HeaderValue, Method, StatusCode, Uri, Version},
    response::{IntoResponse, Response},
    Router,
};
use hyper_util::rt::TokioIo;
use serde_json::{json, Value};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpStream,
    sync::broadcast,
};

use crate::{agent_tools::random_key, state::App};

const OPEN: &str = "/__crew/open";
const KEY_FOR: Duration = Duration::from_secs(60);
const COOKIE_FOR: Duration = Duration::from_secs(7 * 24 * 3600);
const SCAN_EVERY: Duration = Duration::from_secs(3);

/// Where previews are served: the text around `{port}` in the host name.
struct Names {
    scheme: String,
    before: String,
    after: String,
}

impl Names {
    /// The port must be in the host name: cookies and scripts of one dev
    /// server must not reach another's, which only separate hosts give.
    fn parse(template: &str) -> Result<Names> {
        let template = template.trim().trim_end_matches('/');
        let (scheme, host) = template.split_once("://").context("it needs https://")?;
        ensure!(matches!(scheme, "http" | "https"), "it needs https://");
        let (before, after) = host.split_once("{port}").context("it needs {port} in the host name")?;
        ensure!(!host.contains('/') && !after.contains("{port}") && !after.starts_with(|c: char| c.is_ascii_digit()), "{{port}} goes in the host name, once, and nothing follows the name");
        Ok(Names { scheme: scheme.into(), before: before.to_ascii_lowercase(), after: after.to_ascii_lowercase() })
    }

    fn origin(&self, port: u16) -> String {
        format!("{}://{}{port}{}", self.scheme, self.before, self.after)
    }

    fn port(&self, host: &str) -> Option<u16> {
        let host = host.to_ascii_lowercase();
        let digits = host.strip_prefix(&self.before)?.strip_suffix(&self.after)?;
        let port = digits.parse().ok()?;
        // One spelling per port, so `05173` is not a second name with its own cookies.
        (digits == format!("{port}")).then_some(port)
    }

    /// `__Host-` keeps a neighbouring name from planting its own cookie; it needs https.
    fn cookie(&self) -> &'static str {
        if self.scheme == "https" { "__Host-crew-preview" } else { "crew-preview" }
    }
}

struct Pass {
    port: u16,
    until: Instant,
}

pub struct Previews {
    names: Option<Names>,
    /// Crew's own page, where a visitor without a cookie is sent.
    page: Option<String>,
    /// yardd's own ports. It trusts loopback, so it is never a dev server.
    own: [u16; 2],
    keys: Mutex<HashMap<String, Pass>>,
    cookies: Mutex<HashMap<String, Pass>>,
    /// Dev servers found, by port: the sessions they belong to.
    found: Mutex<BTreeMap<u16, Vec<String>>>,
    /// Ports the owner closed, until opened again.
    closed: Mutex<BTreeSet<u16>>,
    /// A port just closed, to the connections passing through it.
    cut: broadcast::Sender<u16>,
}

impl Previews {
    pub fn new(port: u16) -> Previews {
        let names = std::env::var("YARD_PREVIEW_URL").ok().filter(|t| !t.trim().is_empty()).and_then(|t| {
            Names::parse(&t).map_err(|e| eprintln!("yardd: YARD_PREVIEW_URL ignored: {e:#}")).ok()
        });
        let own_port = std::env::var("YARD_PREVIEW_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(port.wrapping_add(1));
        let page = crate::ws::allowed_origins().into_iter().next();
        Previews { names, page, own: [port, own_port], keys: Default::default(), cookies: Default::default(), found: Default::default(), closed: Default::default(), cut: broadcast::channel(16).0 }
    }

    pub fn view(&self) -> Value {
        let Some(names) = &self.names else { return Value::Null };
        let found = self.found.lock().unwrap().clone();
        let closed = self.closed.lock().unwrap().clone();
        let now = Instant::now();
        let open: BTreeSet<u16> = self.cookies.lock().unwrap().values().filter(|p| p.until > now).map(|p| p.port).collect();
        let ports: BTreeSet<u16> = found.keys().chain(&open).chain(&closed).copied().collect();
        json!({
            "url": format!("{}://{}{{port}}{}", names.scheme, names.before, names.after),
            // `running` is what was found; an address typed by hand may be open without it.
            "ports": ports.iter().map(|port| json!({
                "port": port,
                "sessions": found.get(port).cloned().unwrap_or_default(),
                "running": found.contains_key(port),
                "open": open.contains(port),
                "closed": closed.contains(port),
            })).collect::<Vec<_>>(),
        })
    }

    fn allowed(&self, port: u16) -> bool {
        port >= 1024 && !self.own.contains(&port)
    }

    /// `preview.open`: the address that lets this browser in, once. A closed
    /// port takes `reopen`, which only a click in Crew sends.
    pub fn open(&self, port: u16, path: &str, reopen: bool) -> Result<String> {
        let names = self.names.as_ref().context("This Crew has no address for dev servers. Set YARD_PREVIEW_URL")?;
        if !self.allowed(port) {
            bail!("Port {port} cannot be opened from here");
        }
        {
            let mut closed = self.closed.lock().unwrap();
            if reopen {
                closed.remove(&port);
            }
            ensure!(!closed.contains(&port), "Port {port} is closed");
        }
        let key = random_key();
        put(&self.keys, key.clone(), port, KEY_FOR);
        // The path stays readable: only what would end the query is escaped.
        let to: String = local_path(path).bytes().map(|b| if b.is_ascii_alphanumeric() || b"/-._~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
        Ok(format!("{}{OPEN}?key={key}&to={to}", names.origin(port)))
    }

    /// `preview.close`: nobody in, and nobody back in by themselves.
    pub fn close(&self, port: u16) {
        self.closed.lock().unwrap().insert(port);
        self.keys.lock().unwrap().retain(|_, p| p.port != port);
        self.cookies.lock().unwrap().retain(|_, p| p.port != port);
        let _ = self.cut.send(port);
    }

    fn signed_in(&self, headers: &HeaderMap, name: &str, port: u16) -> bool {
        let cookies = self.cookies.lock().unwrap();
        cookie_pairs(headers).any(|c| {
            c.split_once('=').is_some_and(|(k, v)| k == name && cookies.get(v).is_some_and(|p| p.port == port && p.until > Instant::now()))
        })
    }
}

fn put(map: &Mutex<HashMap<String, Pass>>, key: String, port: u16, lasts: Duration) {
    let now = Instant::now();
    let mut map = map.lock().unwrap();
    map.retain(|_, p| p.until > now);
    map.insert(key, Pass { port, until: now + lasts });
}

fn cookie_pairs(headers: &HeaderMap) -> impl Iterator<Item = &str> {
    headers.get_all(header::COOKIE).iter().filter_map(|v| v.to_str().ok()).flat_map(|v| v.split(';')).map(str::trim)
}

/// A path on the preview itself, never another site (`//host`, `/\host`).
fn local_path(path: &str) -> &str {
    let ok = path.starts_with('/') && !path[1..].starts_with(['/', '\\']) && !path.contains(|c: char| c.is_control());
    if ok { path } else { "/" }
}

fn unescape(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        let hex = (b[i] == b'%').then(|| b.get(i + 1..i + 3)).flatten().and_then(|h| std::str::from_utf8(h).ok()).and_then(|h| u8::from_str_radix(h, 16).ok());
        out.push(hex.unwrap_or(b[i]));
        i += if hex.is_some() { 3 } else { 1 };
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Listen for previews, when they are set up. A taken port costs previews, not Crew.
pub async fn start(app: &Arc<App>, binds: &[IpAddr]) {
    if app.previews.names.is_none() {
        return;
    }
    if app.previews.page.is_none() {
        eprintln!("yardd: YARD_PREVIEW_URL needs YARD_ALLOW_ORIGIN, the page that lets visitors in; previews are off");
        return;
    }
    let router = Router::new().fallback(serve).with_state(app.clone());
    for ip in binds {
        let addr = SocketAddr::new(*ip, app.previews.own[1]);
        match tokio::net::TcpListener::bind(addr).await {
            Ok(listener) => {
                eprintln!("yardd: dev servers on http://{addr}");
                let router = router.clone();
                tokio::spawn(async move { axum::serve(listener, router).await });
            }
            Err(e) => eprintln!("yardd: dev servers cannot be served on {addr}: {e}"),
        }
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
    (StatusCode::FOUND, [(header::LOCATION, to), (header::CACHE_CONTROL, HeaderValue::from_static("no-store")), (header::REFERRER_POLICY, HeaderValue::from_static("no-referrer"))]).into_response()
}

async fn serve(State(app): State<Arc<App>>, req: Request) -> Response {
    let previews = &app.previews;
    let (Some(names), Some(crew)) = (&previews.names, &previews.page) else { return StatusCode::NOT_FOUND.into_response() };
    let host = req.headers().get(header::HOST).and_then(|h| h.to_str().ok()).unwrap_or("");
    let Some(port) = names.port(host).filter(|p| previews.allowed(*p)) else {
        return page(StatusCode::NOT_FOUND, "Nothing here", "This address is not a dev server's.", false);
    };
    let path = req.uri().path_and_query().map_or("/", |p| p.as_str()).to_string();

    if req.uri().path() == OPEN {
        let query: HashMap<&str, &str> = req.uri().query().unwrap_or("").split('&').filter_map(|p| p.split_once('=')).collect();
        let to = unescape(query.get("to").unwrap_or(&"/"));
        let pass = query.get("key").and_then(|k| previews.keys.lock().unwrap().remove(*k));
        if !pass.is_some_and(|p| p.port == port && p.until > Instant::now()) {
            return page(StatusCode::FORBIDDEN, "This link was already used", "Open the dev server from Crew again.", false);
        }
        let token = random_key();
        put(&previews.cookies, token.clone(), port, COOKIE_FOR);
        tell(&app);
        let secure = if names.scheme == "https" { "; Secure" } else { "" };
        let cookie = format!("{}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={}{secure}", names.cookie(), COOKIE_FOR.as_secs());
        let mut res = redirect(local_path(&to));
        if let Ok(v) = HeaderValue::from_str(&cookie) {
            res.headers_mut().insert(header::SET_COOKIE, v);
        }
        return res;
    }

    if !previews.signed_in(req.headers(), names.cookie(), port) {
        let accepts = req.headers().get(header::ACCEPT).and_then(|a| a.to_str().ok()).unwrap_or("");
        // Only a page can go round by Crew; a script's request just fails.
        if req.method() == Method::GET && accepts.contains("text/html") {
            return redirect(&format!("{crew}/#/preview/{port}{path}"));
        }
        return (StatusCode::UNAUTHORIZED, "Open this dev server from Crew first").into_response();
    }
    // Listening before the check: a close in between is not missed.
    let cut = previews.cut.subscribe();
    if !previews.signed_in(req.headers(), names.cookie(), port) {
        return (StatusCode::UNAUTHORIZED, "This dev server was closed").into_response();
    }
    match forward(req, names, port, &path, cut).await {
        Ok(res) => res,
        Err(_) => page(StatusCode::BAD_GATEWAY, &format!("Nothing is running on port {port}"), "This page opens by itself once the dev server answers.", true),
    }
}

/// `localhost` is one address or the other, and Node often picks only `::1`.
async fn connect(port: u16) -> Result<TcpStream> {
    match TcpStream::connect((Ipv4Addr::LOCALHOST, port)).await {
        Ok(s) => Ok(s),
        Err(_) => Ok(TcpStream::connect((Ipv6Addr::LOCALHOST, port)).await?),
    }
}

async fn forward(mut req: Request, names: &Names, port: u16, path: &str, cut: broadcast::Receiver<u16>) -> Result<Response> {
    let io = TokioIo::new(connect(port).await?);
    let (mut sender, conn) = hyper::client::conn::http1::handshake::<_, Body>(io).await?;
    let until = closed(cut.resubscribe(), port);
    tokio::spawn(async move {
        tokio::select! { _ = conn.with_upgrades() => {}, _ = until => {} }
    });

    let upgrading = req.headers().contains_key(header::UPGRADE);
    let browser = upgrading.then(|| hyper::upgrade::on(&mut req));
    let public = names.origin(port);
    let local = format!("http://localhost:{port}");
    let (mut parts, body) = req.into_parts();
    parts.uri = path.parse::<Uri>()?;
    parts.version = Version::HTTP_11;
    request_headers(&mut parts.headers, names.cookie(), &public, &local, upgrading)?;
    let mut res = sender.send_request(Request::from_parts(parts, body)).await?;

    if res.status() == StatusCode::SWITCHING_PROTOCOLS {
        let server = hyper::upgrade::on(&mut res);
        if let Some(browser) = browser {
            tokio::spawn(async move {
                if let (Ok(a), Ok(b)) = tokio::join!(browser, server) {
                    let (mut a, mut b) = (TokioIo::new(a), TokioIo::new(b));
                    tokio::select! { _ = tokio::io::copy_bidirectional(&mut a, &mut b) => {}, _ = closed(cut, port) => {} }
                }
            });
        }
    } else {
        for name in [header::CONNECTION, header::TRANSFER_ENCODING, HeaderName::from_static("keep-alive")] {
            res.headers_mut().remove(name);
        }
    }
    // A redirect to itself by the only name it knows.
    let to = res.headers().get(header::LOCATION).and_then(|l| l.to_str().ok()).and_then(|l| {
        [local, format!("http://127.0.0.1:{port}")].iter().find_map(|o| l.strip_prefix(o.as_str()).filter(|r| r.is_empty() || r.starts_with(['/', '?', '#'])).map(|r| format!("{public}{r}")))
    });
    if let Some(to) = to {
        res.headers_mut().insert(header::LOCATION, HeaderValue::from_str(&to)?);
    }
    Ok(res.map(Body::new))
}

async fn closed(mut cut: broadcast::Receiver<u16>, port: u16) {
    loop {
        match cut.recv().await {
            Ok(p) if p != port => {}
            // Fell behind: it may have been this one, and a page reconnects.
            _ => return,
        }
    }
}

/// Every window's list of tunnels.
pub fn tell(app: &App) {
    app.broadcast(json!({ "op": "previews", "previews": app.previews.view() }));
}

fn request_headers(headers: &mut HeaderMap, cookie: &str, public: &str, local: &str, upgrading: bool) -> Result<()> {
    // What the reverse proxy added names the public address, which would undo
    // `Host` (Next compares Origin with X-Forwarded-Host).
    let drop: Vec<HeaderName> = headers.keys().filter(|k| k.as_str().starts_with("x-forwarded-") || k.as_str().starts_with("cf-") || matches!(k.as_str(), "forwarded" | "x-real-ip" | "keep-alive")).cloned().collect();
    for name in drop {
        headers.remove(name);
    }
    if !upgrading {
        headers.remove(header::CONNECTION);
    }
    headers.insert(header::HOST, HeaderValue::from_str(local.trim_start_matches("http://"))?);
    if headers.get(header::ORIGIN).is_some_and(|o| o.as_bytes() == public.as_bytes()) {
        headers.insert(header::ORIGIN, HeaderValue::from_str(local)?);
    }
    if let Some(rest) = headers.get(header::REFERER).and_then(|r| r.to_str().ok()).and_then(|r| r.strip_prefix(public)).map(str::to_string) {
        headers.insert(header::REFERER, HeaderValue::from_str(&format!("{local}{rest}"))?);
    }
    // The way in stays here: the dev server, and what it runs, never sees it.
    let kept: Vec<&str> = cookie_pairs(headers).filter(|c| c.split_once('=').is_none_or(|(k, _)| k != cookie)).collect();
    let kept = kept.join("; ");
    headers.remove(header::COOKIE);
    if !kept.is_empty() {
        headers.insert(header::COOKIE, HeaderValue::from_str(&kept)?);
    }
    Ok(())
}

/// Tell every window which sessions have a dev server, as they come and go.
async fn watch(app: Arc<App>) {
    // Whether what listens there speaks HTTP, by socket, so each is asked once.
    let mut web: HashMap<(u16, u64), bool> = HashMap::new();
    loop {
        tokio::time::sleep(SCAN_EVERY).await;
        if app.tx.receiver_count() == 0 {
            continue;
        }
        let looking = app.clone();
        let Ok(listening) = tokio::task::spawn_blocking(move || listening(&looking)).await else { continue };
        web.retain(|k, _| listening.iter().any(|l| (l.port, l.inode) == *k));
        let mut found: BTreeMap<u16, Vec<String>> = BTreeMap::new();
        for l in listening {
            let key = (l.port, l.inode);
            if !web.contains_key(&key) {
                web.insert(key, speaks_http(l.port).await);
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

struct Listening {
    port: u16,
    inode: u64,
    sessions: Vec<String>,
}

/// A database or a debugger also listens, and has no page to open.
async fn speaks_http(port: u16) -> bool {
    let asked = async {
        let mut s = connect(port).await?;
        s.write_all(format!("HEAD / HTTP/1.1\r\nHost: localhost:{port}\r\nConnection: close\r\n\r\n").as_bytes()).await?;
        let mut head = [0u8; 12];
        s.read_exact(&mut head).await?;
        anyhow::Ok(head.starts_with(b"HTTP/1.") && &head[9..] != b"400")
    };
    // One still building its first page is slow to answer, and is a dev server.
    tokio::time::timeout(Duration::from_secs(5), asked).await.map_or(true, |r| r.unwrap_or(false))
}

/// Ports a session's processes listen on: those the guard knows as its own,
/// and any started in its folder. Linux only, from /proc; elsewhere none.
fn listening(app: &App) -> Vec<Listening> {
    let mut sockets: HashMap<u64, u16> = HashMap::new();
    for table in ["/proc/net/tcp", "/proc/net/tcp6"] {
        sockets.extend(std::fs::read_to_string(table).unwrap_or_default().lines().skip(1).filter_map(listener));
    }
    sockets.retain(|_, port| app.previews.allowed(*port));
    if sockets.is_empty() {
        return Vec::new();
    }
    let folders: Vec<(String, String)> = {
        let map = app.sessions.lock().unwrap();
        map.values().filter(|s| !s.meta.archived && !crate::private::internal(&s.meta.id)).map(|s| (s.meta.id.clone(), s.meta.cwd.clone())).collect()
    };
    let mut owners: HashMap<u32, Vec<String>> = HashMap::new();
    let mut engines: Vec<u32> = vec![std::process::id()];
    for (sid, _) in &folders {
        for p in app.guard.procs(sid) {
            let Some(pid) = p["pid"].as_u64().map(|p| p as u32) else { continue };
            if p["engine"] == true {
                engines.push(pid);
            } else {
                owners.entry(pid).or_default().push(sid.clone());
            }
        }
    }
    let mut out = Vec::new();
    for entry in std::fs::read_dir("/proc").into_iter().flatten().flatten() {
        let Some(pid) = entry.file_name().to_str().and_then(|n| n.parse::<u32>().ok()).filter(|p| !engines.contains(p)) else { continue };
        // Another user's process keeps its files to itself: not a session's.
        let Ok(fds) = std::fs::read_dir(entry.path().join("fd")) else { continue };
        let mine: Vec<(u64, u16)> = fds
            .flatten()
            .filter_map(|fd| std::fs::read_link(fd.path()).ok())
            .filter_map(|to| to.to_str()?.strip_prefix("socket:[")?.strip_suffix(']')?.parse::<u64>().ok())
            .filter_map(|inode| sockets.get(&inode).map(|port| (inode, *port)))
            .collect();
        if mine.is_empty() {
            continue;
        }
        let sessions = owners.get(&pid).cloned().unwrap_or_else(|| {
            let cwd = std::fs::read_link(entry.path().join("cwd")).unwrap_or_default();
            folders.iter().filter(|(_, folder)| Path::new(folder).components().count() > 1 && cwd.starts_with(folder)).map(|(sid, _)| sid.clone()).collect()
        });
        if !sessions.is_empty() {
            out.extend(mine.into_iter().map(|(inode, port)| Listening { port, inode, sessions: sessions.clone() }));
        }
    }
    out
}

/// `(inode, port)` of a line of /proc/net/tcp that is a listening socket.
fn listener(line: &str) -> Option<(u64, u16)> {
    let f: Vec<&str> = line.split_whitespace().collect();
    if *f.get(3)? != "0A" {
        return None;
    }
    let port = u16::from_str_radix(f[1].rsplit(':').next()?, 16).ok()?;
    Some((f.get(9)?.parse().ok()?, port))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_is_one_port_and_nothing_else() {
        let n = Names::parse("https://crew-{port}.example.com/").unwrap();
        assert_eq!(n.origin(5173), "https://crew-5173.example.com");
        assert_eq!(n.port("Crew-5173.example.com"), Some(5173));
        for host in ["crew-05173.example.com", "crew-99999.example.com", "crew-.example.com", "crew-5173.example.com.evil.com", "crew-5173.example.org", "crew.example.com", "crew-+5173.example.com", ""] {
            assert_eq!(n.port(host), None, "{host}");
        }
        for bad in ["crew-{port}.example.com", "https://crew.example.com", "https://crew.example.com/{port}", "https://{port}.{port}.example.com", "ftp://{port}.example.com"] {
            assert!(Names::parse(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn a_way_back_stays_on_the_preview() {
        assert_eq!(local_path("/a?b=1&c#d"), "/a?b=1&c#d");
        for bad in ["//evil.com", "/\\evil.com", "https://evil.com", "", "/a\r\nSet-Cookie: x"] {
            assert_eq!(local_path(bad), "/", "{bad:?}");
        }
        assert_eq!(unescape("%2Fa%3Fb%3D1%25"), "/a?b=1%");
        assert_eq!(unescape("%zz%"), "%zz%");
    }

    #[test]
    fn listening_sockets_are_read_from_proc() {
        let line = "   0: 0100007F:1435 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 987654 1 0 100";
        assert_eq!(listener(line), Some((987654, 5173)));
        assert_eq!(listener(&line.replace(" 0A ", " 01 ")), None);
    }

    #[test]
    fn the_dev_server_sees_localhost_and_never_the_cookie() {
        let mut h = HeaderMap::new();
        for (k, v) in [("host", "crew-5173.example.com"), ("origin", "https://crew-5173.example.com"), ("x-forwarded-host", "crew-5173.example.com"), ("cookie", "a=1; __Host-crew-preview=secret; b=2")] {
            h.insert(HeaderName::from_static(k), HeaderValue::from_static(v));
        }
        request_headers(&mut h, "__Host-crew-preview", "https://crew-5173.example.com", "http://localhost:5173", false).unwrap();
        assert_eq!((&h["host"], &h["origin"], &h["cookie"]), (&HeaderValue::from_static("localhost:5173"), &HeaderValue::from_static("http://localhost:5173"), &HeaderValue::from_static("a=1; b=2")));
        assert!(!h.contains_key("x-forwarded-host"));
        // Another site's page stays another site's.
        h.insert(header::ORIGIN, HeaderValue::from_static("https://evil.example.com"));
        request_headers(&mut h, "x", "https://crew-5173.example.com", "http://localhost:5173", false).unwrap();
        assert_eq!(h["origin"], "https://evil.example.com");
    }
}
