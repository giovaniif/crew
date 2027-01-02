mod common;

use std::process::{Command, Stdio};

use common::*;
use serde_json::json;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
};
async fn dev_server() -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        while let Ok((mut s, _)) = listener.accept().await {
            tokio::spawn(async move {
                let mut seen = Vec::new();
                let mut b = [0u8; 1024];
                while !seen.windows(4).any(|w| w == b"\r\n\r\n") {
                    let n = s.read(&mut b).await.unwrap_or(0);
                    if n == 0 {
                        return;
                    }
                    seen.extend_from_slice(&b[..n]);
                }
                let text = String::from_utf8_lossy(&seen).into_owned();
                if text.to_lowercase().contains("upgrade: websocket") {
                    s.write_all(b"HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n").await.unwrap();
                    while let Ok(n @ 1..) = s.read(&mut b).await {
                        s.write_all(&b[..n]).await.unwrap();
                    }
                } else if text.starts_with("GET /old") {
                    s.write_all(
                        format!("HTTP/1.1 302 Found\r\nLocation: http://localhost:{port}/new\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").as_bytes(),
                    )
                    .await
                    .unwrap();
                } else {
                    s.write_all(format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{text}", text.len()).as_bytes()).await.unwrap();
                }
            });
        }
    });
    port
}

async fn get(at: u16, host: &str, path: &str, more: &str) -> String {
    let mut s = TcpStream::connect(("127.0.0.1", at)).await.unwrap();
    s.write_all(format!("GET {path} HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n{more}\r\n").as_bytes()).await.unwrap();
    let mut out = String::new();
    tokio::time::timeout(WAIT, s.read_to_string(&mut out)).await.expect("no answer").unwrap();
    out
}

fn header<'a>(answer: &'a str, name: &str) -> &'a str {
    answer.lines().find_map(|l| l.split_once(": ").filter(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v)).unwrap_or("")
}

#[tokio::test]
async fn a_dev_server_opens_for_the_owner_only() {
    let sb = Sandbox::new("preview");
    let at = free_port();
    let d = sb.start_with(&[
        ("YARD_PREVIEW_URL", "http://crew-{port}.example.com"),
        ("YARD_PREVIEW_PORT", &at.to_string()),
        ("YARD_ALLOW_ORIGIN", "https://crew.example.com"),
    ]);
    let mut c = d.client().await;
    let app = dev_server().await;
    let host = format!("crew-{app}.example.com");
    let page = get(at, &host, "/a?b=1", "Accept: text/html\r\n").await;
    assert_eq!(header(&page, "location"), format!("https://crew.example.com/#/preview/{app}/a?b=1"));
    assert!(get(at, &host, "/a", "").await.starts_with("HTTP/1.1 401"));
    assert!(get(at, &host, "/a", "Cookie: crew-preview=guess\r\n").await.starts_with("HTTP/1.1 401"));
    for name in ["crew.example.com".to_string(), format!("crew-{}.example.com", d.port), format!("crew-{at}.example.com"), "crew-22.example.com".into()] {
        assert!(get(at, &name, "/health", "").await.starts_with("HTTP/1.1 404"), "{name}");
    }
    let from = c.mark();
    c.send(json!({ "op": "preview.open", "port": d.port })).await;
    c.wait_error(from, "preview.open").await;
    c.send(json!({ "op": "preview.open", "port": app, "path": "/a?b=1", "ref": "r1" })).await;
    let url = c.wait_after(from, "the address", |m| m["ref"] == "r1").await["url"].as_str().unwrap().to_string();
    let way_in = url.strip_prefix(&format!("http://{host}")).expect(&url).to_string();
    let opened = get(at, &host, &way_in, "").await;
    assert_eq!(header(&opened, "location"), "/a?b=1");
    let cookie = header(&opened, "set-cookie").split(';').next().unwrap().to_string();
    assert!(header(&opened, "set-cookie").contains("HttpOnly; SameSite=Lax"));
    assert!(get(at, &host, &way_in, "").await.starts_with("HTTP/1.1 403"));

    let seen = get(at, &host, "/a?b=1", &format!("Cookie: x=1; {cookie}\r\nOrigin: http://{host}\r\nX-Forwarded-Host: {host}\r\n")).await;
    assert!(seen.contains("GET /a?b=1 HTTP/1.1") && seen.contains(&format!("localhost:{app}")) && seen.contains("x=1"), "{seen}");
    assert!(!seen.contains("crew-") && !seen.contains(cookie.split_once('=').unwrap().1), "{seen}");
    let moved = get(at, &host, "/old", &format!("Cookie: {cookie}\r\n")).await;
    assert_eq!(header(&moved, "location"), format!("http://{host}/new"));
    let post = |more: &str| format!("Cookie: {cookie}\r\n{more}");
    let neighbour = "Origin: http://crew-3000.example.com\r\nSec-Fetch-Site: same-site\r\nSec-Fetch-Mode: cors\r\n";
    let image = "Sec-Fetch-Site: same-site\r\nSec-Fetch-Mode: no-cors\r\nSec-Fetch-Dest: image\r\n";
    let frame = "Sec-Fetch-Site: same-site\r\nSec-Fetch-Mode: navigate\r\nSec-Fetch-Dest: iframe\r\n";
    let socket = "Origin: http://crew-3000.example.com\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n";
    for theirs in [neighbour, image, frame, socket] {
        assert!(get(at, &host, "/a", &post(theirs)).await.starts_with("HTTP/1.1 403"), "{theirs}");
    }
    let visit =
        "Sec-Fetch-Site: same-site\r\nSec-Fetch-Mode: navigate\r\nSec-Fetch-Dest: document\r\nAuthorization: Basic c2VjcmV0\r\nX-Auth-Request-User: me\r\n";
    let seen = get(at, &host, "/a", &post(visit)).await;
    assert!(seen.starts_with("HTTP/1.1 200") && !seen.to_lowercase().contains("auth"), "{seen}");
    let other = dev_server().await;
    assert!(get(at, &format!("crew-{other}.example.com"), "/", &format!("Cookie: {cookie}\r\n")).await.starts_with("HTTP/1.1 401"));
    let mut s = TcpStream::connect(("127.0.0.1", at)).await.unwrap();
    s.write_all(format!("GET /hmr HTTP/1.1\r\nHost: {host}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nCookie: {cookie}\r\n\r\n").as_bytes())
        .await
        .unwrap();
    let mut head = Vec::new();
    while !head.ends_with(b"\r\n\r\n") {
        head.push(s.read_u8().await.unwrap());
    }
    assert!(head.starts_with(b"HTTP/1.1 101"));
    s.write_all(b"ping").await.unwrap();
    let mut back = [0u8; 4];
    s.read_exact(&mut back).await.unwrap();
    assert_eq!(&back, b"ping");
    let from = c.mark();
    c.send(json!({ "op": "preview.close", "port": app })).await;
    let is = |m: &serde_json::Value, open: bool, closed: bool| {
        m["op"] == "previews" && m["previews"]["ports"].as_array().unwrap().iter().any(|p| p["port"] == app && p["open"] == open && p["closed"] == closed)
    };
    c.wait_after(from, "it closed", |m| is(m, false, true)).await;
    let cut = tokio::time::timeout(WAIT, s.read(&mut back)).await.expect("still connected");
    assert!(matches!(cut, Ok(0) | Err(_)));
    assert!(get(at, &host, "/a", &format!("Cookie: {cookie}\r\n")).await.starts_with("HTTP/1.1 401"));
    let from = c.mark();
    c.send(json!({ "op": "preview.open", "port": app })).await;
    c.wait_error(from, "preview.open").await;
    c.send(json!({ "op": "preview.open", "port": app, "reopen": true, "ref": "r2" })).await;
    let url = c.wait_after(from, "a new address", |m| m["ref"] == "r2").await["url"].as_str().unwrap().to_string();
    let from = c.mark();
    get(at, &host, url.strip_prefix(&format!("http://{host}")).unwrap(), "").await;
    c.wait_after(from, "it open", |m| is(m, true, false)).await;
}
#[tokio::test]
async fn an_address_made_before_closing_no_longer_opens() {
    let sb = Sandbox::new("preview-closed");
    let at = free_port();
    let d = sb.start_with(&[
        ("YARD_PREVIEW_URL", "http://crew-{port}.example.com"),
        ("YARD_PREVIEW_PORT", &at.to_string()),
        ("YARD_ALLOW_ORIGIN", "https://crew.example.com"),
    ]);
    let mut c = d.client().await;
    let app = dev_server().await;
    let host = format!("crew-{app}.example.com");
    let from = c.mark();
    c.send(json!({ "op": "preview.open", "port": app, "ref": "r1" })).await;
    let url = c.wait_after(from, "the address", |m| m["ref"] == "r1").await["url"].as_str().unwrap().to_string();
    c.send(json!({ "op": "preview.close", "port": app })).await;
    c.wait_after(from, "it closed", |m| m["op"] == "previews" && m["previews"]["ports"][0]["closed"] == true).await;
    assert!(get(at, &host, url.strip_prefix(&format!("http://{host}")).unwrap(), "").await.starts_with("HTTP/1.1 403"));
}

#[tokio::test]
async fn without_a_page_to_let_visitors_in_there_are_no_dev_servers() {
    let sb = Sandbox::new("preview-off");
    let d = sb.start_with(&[("YARD_PREVIEW_URL", "http://crew-{port}.example.com")]);
    let mut c = d.client().await;
    let from = c.mark();
    c.send(json!({ "op": "preview.open", "port": 5173 })).await;
    assert!(c.wait_error(from, "preview.open").await.contains("no address for dev servers"));
}

#[tokio::test]
async fn a_port_that_is_taken_turns_dev_servers_off() {
    let sb = Sandbox::new("preview-taken");
    let taken = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let d = sb.start_with(&[
        ("YARD_PREVIEW_URL", "http://crew-{port}.example.com"),
        ("YARD_PREVIEW_PORT", &taken.local_addr().unwrap().port().to_string()),
        ("YARD_ALLOW_ORIGIN", "https://crew.example.com"),
    ]);
    let mut c = d.client().await;
    let from = c.mark();
    c.send(json!({ "op": "preview.open", "port": 5173 })).await;
    assert!(c.wait_error(from, "preview.open").await.contains("no address for dev servers"));
}

#[cfg(target_os = "linux")]
#[tokio::test]
async fn a_session_shows_the_dev_server_running_in_its_folder() {
    let sb = Sandbox::new("preview-found");
    let at = free_port();
    let d = sb.start_with(&[
        ("YARD_PREVIEW_URL", "https://crew-{port}.example.com"),
        ("YARD_PREVIEW_PORT", &at.to_string()),
        ("YARD_ALLOW_ORIGIN", "https://crew.example.com"),
    ]);
    let mut c = d.client().await;
    let cwd = sb.folder("app");
    let sid = c.create(&cwd, "hi", json!({})).await;
    let port = free_port();
    let from = c.mark();
    let mut server = Command::new("python3")
        .args(["-m", "http.server", &port.to_string(), "--bind", "127.0.0.1"])
        .current_dir(&cwd)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
    let found = c.wait_after(from, "the dev server", |m| m["op"] == "previews" && m["previews"]["ports"][0]["port"] == port).await;
    assert_eq!(found["previews"]["ports"][0]["sessions"], json!([sid]));
    assert_eq!(found["previews"]["url"], "https://crew-{port}.example.com");
    let from = c.mark();
    server.kill().unwrap();
    server.wait().unwrap();
    c.wait_after(from, "it to go", |m| m["op"] == "previews" && m["previews"]["ports"] == json!([])).await;
}

#[tokio::test]
async fn crew_frames_a_dev_server_with_the_inspector() {
    let sb = Sandbox::new("preview-frame");
    let at = free_port();
    let d = sb.start_with(&[
        ("YARD_PREVIEW_URL", "http://crew-{port}.example.com"),
        ("YARD_PREVIEW_PORT", &at.to_string()),
        ("YARD_ALLOW_ORIGIN", "https://crew.example.com"),
    ]);
    let mut c = d.client().await;
    let app = dev_server().await;
    let host = format!("crew-{app}.example.com");
    c.send(json!({ "op": "preview.open", "port": app, "ref": "r1" })).await;
    let url = c.wait_for("the address", |m| m["ref"] == "r1").await["url"].as_str().unwrap().to_string();
    let way_in = url.strip_prefix(&format!("http://{host}")).expect(&url).to_string();
    let framed = "Sec-Fetch-Dest: iframe\r\nSec-Fetch-Mode: navigate\r\nSec-Fetch-Site: same-site\r\n";
    let from_crew = format!("{framed}Referer: https://crew.example.com/\r\n");
    let opened = get(at, &host, &way_in, &from_crew).await;
    let cookie = header(&opened, "set-cookie").split(';').next().unwrap().to_string();
    let signed = format!("Cookie: {cookie}\r\n");
    let elsewhere = get(at, &host, "/a", &format!("{signed}{framed}Referer: https://evil.example.com/\r\n")).await;
    assert!(elsewhere.starts_with("HTTP/1.1 403"), "{elsewhere}");
    let page = get(at, &host, "/a", &format!("{signed}{from_crew}")).await;
    assert!(page.starts_with("HTTP/1.1 200"), "{page}");
    assert_eq!(header(&page, "content-security-policy"), "frame-ancestors 'self' https://crew.example.com");
    let script = get(at, &host, "/__crew/inspect.js", &signed).await;
    assert!(script.contains("crew: \"inspect\""), "{script}");
}
