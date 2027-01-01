mod common;

use std::fs;
use std::os::unix::fs::{symlink, PermissionsExt};
use std::path::Path;

use common::*;
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio_tungstenite::tungstenite::{client::IntoClientRequest, Message};

const XVNC: &str = r#"#!/usr/bin/env python3
import os, socket, sys, threading
threading.Timer(90, lambda: os._exit(0)).start()
at = socket.socket(socket.AF_UNIX)
at.bind(sys.argv[sys.argv.index("-rfbunixpath") + 1])
at.listen()
os.write(1, b"77\n")
os.close(1)
def serve(c):
    c.sendall(b"RFB 003.008\n")
    while True:
        data = c.recv(4096)
        if not data:
            return
        c.sendall(b"heard " + data)
while True:
    threading.Thread(target=serve, args=(at.accept()[0],), daemon=True).start()
"#;

const PROGRAMS: [&str; 9] = ["xkbcomp", "openbox", "tint2", "xdotool", "scrot", "pcmanfm", "xterm", "playwright-mcp", "google-chrome"];

fn program(dir: &Path, name: &str, text: &str) {
    fs::write(dir.join(name), text).unwrap();
    fs::set_permissions(dir.join(name), fs::Permissions::from_mode(0o755)).unwrap();
}

fn a_computer(sb: &Sandbox) -> String {
    let bin = sb.root.join("computer-bin");
    fs::create_dir_all(&bin).unwrap();
    for name in PROGRAMS {
        program(&bin, name, "#!/bin/sh\nexit 0\n");
    }
    program(&bin, "Xvnc", XVNC);
    format!("{}:{}:{}", bin.display(), fake_bin().display(), std::env::var("PATH").unwrap())
}

async fn says(port: u16, query: &str) -> Vec<Message> {
    let mut req = format!("ws://127.0.0.1:{port}/computer/screen?{query}").into_client_request().unwrap();
    req.headers_mut().insert("origin", format!("http://127.0.0.1:{port}").parse().unwrap());
    let (mut ws, _) = tokio_tungstenite::connect_async(req).await.expect("our page");
    let mut said = vec![];
    while let Ok(Some(Ok(msg))) = tokio::time::timeout(std::time::Duration::from_secs(20), ws.next()).await {
        match msg {
            Message::Ping(_) => continue,
            Message::Binary(ref b) if b.starts_with(b"RFB") => ws.send(Message::Binary(b"TEST-key".to_vec())).await.unwrap(),
            Message::Binary(_) => {
                said.push(msg);
                break;
            }
            _ => {}
        }
        said.push(msg);
    }
    said
}

fn reason(said: &[Message]) -> String {
    match said.last() {
        Some(Message::Close(Some(frame))) => frame.reason.to_string(),
        other => panic!("{other:?}"),
    }
}

#[tokio::test]
async fn a_connected_hosts_computer_shows_through_the_hub() {
    let (far_sb, hub_sb) = (Sandbox::new("computer-far"), Sandbox::new("computer-hub"));
    let far = far_sb.start_with(&[("PATH", &a_computer(&far_sb)), ("YARD_BROWSER", "")]);
    let hub = hub_sb.start_with(&[("YARD_BROWSER", "/nonexistent/chromium")]);
    let mut c = hub.client().await;
    c.send(json!({ "op": "host.add", "name": "box", "kind": "direct", "url": far.url() })).await;
    let hosts = c.wait_for("the host", |m| m["op"] == "hosts" && m["hosts"][0]["status"] == "connected").await;
    let host = hosts["hosts"][0]["id"].as_str().unwrap().to_string();

    let from = c.mark();
    c.send(json!({ "op": "engines.status", "host": host })).await;
    let status = c.wait_after(from, "its computer", |m| m["op"] == "engines" && m["hostId"] == host.as_str()).await;
    assert_eq!(status["computer"], json!({ "missing": [], "system": std::env::consts::OS }));

    for control in ["false", "true"] {
        let said = says(hub.port, &format!("host={host}&control={control}")).await;
        assert_eq!(said, [Message::Binary(b"RFB 003.008\n".to_vec()), Message::Binary(b"heard TEST-key".to_vec())]);
    }
    assert!(reason(&says(hub.port, "control=true").await).contains("not set up"), "the hub has none of its own");
    assert!(reason(&says(hub.port, "host=nope").await).contains("no such host"));

    c.send(json!({ "op": "computer.install", "host": host })).await;
    let done = c.wait_after(from, "a setup on that host", |m| m["op"] == "computer.install" && m["done"] == true).await;
    assert_eq!((done["hostId"].as_str(), &done["ok"]), (Some(host.as_str()), &json!(true)));
    far.stop();
    hub.stop();
}

fn a_bare_server(sb: &Sandbox, sudo: &str) -> String {
    let bin = sb.root.join("bare-bin");
    fs::create_dir_all(&bin).unwrap();
    for tool in ["bash", "sh", "env", "uname", "id", "mktemp", "rm", "readlink", "chmod", "cat", "dirname", "git"] {
        let real = std::env::split_paths(&std::env::var_os("PATH").unwrap()).map(|d| d.join(tool)).find(|p| p.is_file()).unwrap();
        symlink(real, bin.join(tool)).unwrap();
    }
    for tool in ["curl", "playwright-mcp"] {
        program(&bin, tool, "#!/bin/sh\nexit 0\n");
    }
    program(&bin, "dpkg", "#!/bin/sh\necho amd64\n");
    program(&bin, "sudo", sudo);
    let (made, log) = (bin.display(), sb.root.join("apt.log"));
    program(
        &bin,
        "apt-get",
        &format!(
            "#!/bin/bash\necho \"$*\" >> '{}'\nmake() {{ for p in \"$@\"; do printf '#!/bin/sh\\n' > '{made}'/$p; chmod 755 '{made}'/$p; done; }}\ncase \"$*\" in\n  *tigervnc*) make Xvnc xkbcomp openbox tint2 xdotool scrot pcmanfm xterm ;;\nesac\ncase \"$*\" in\n  *chrome.deb*) make google-chrome ;;\n  *\" chromium\"*) make chromium ;;\nesac\n",
            log.display()
        ),
    );
    bin.display().to_string()
}

async fn set_up(c: &mut Client) -> (Vec<String>, Value) {
    let from = c.mark();
    c.send(json!({ "op": "computer.install" })).await;
    let done = c.wait_after(from, "the end of the setup", |m| m["op"] == "computer.install" && m["done"] == true).await;
    let lines = c.log[from..].iter().filter(|m| m["op"] == "computer.install").filter_map(|m| m["line"].as_str()).map(str::to_string).collect();
    (lines, done["ok"].clone())
}

#[cfg(target_os = "linux")]
#[tokio::test]
async fn one_click_sets_up_a_server_that_needs_no_password() {
    let sb = Sandbox::new("computer-setup");
    let d = sb.start_with(&[("PATH", &a_bare_server(&sb, "#!/bin/sh\n[ \"$1\" = -n ] && exit 0\nexec \"$@\"\n")), ("YARD_BROWSER", "")]);
    let mut c = d.client().await;
    let from = c.mark();
    let (lines, ok) = set_up(&mut c).await;
    assert_eq!(ok, true, "{lines:?}");
    let status = c.wait_after(from, "the new status", |m| m["op"] == "engines").await;
    assert_eq!(status["computer"]["missing"], json!([]));
    d.stop();
}

#[cfg(target_os = "linux")]
#[tokio::test]
async fn a_server_that_wants_a_password_gets_one_command_to_run() {
    let sb = Sandbox::new("computer-password");
    let d = sb.start_with(&[("PATH", &a_bare_server(&sb, "#!/bin/sh\nexit 1\n")), ("YARD_BROWSER", "")]);
    let mut c = d.client().await;
    let (lines, ok) = set_up(&mut c).await;
    assert_eq!(ok, false);
    let script = sb.home().join(".local/share/crew/computer/install.sh");
    assert_eq!(lines, [format!("@@password bash {}", script.display())]);
    assert!(script.is_file());
    assert!(!sb.root.join("apt.log").exists(), "nothing is installed without the password");
    d.stop();
}
