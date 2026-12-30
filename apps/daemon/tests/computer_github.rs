mod common;

use std::{fs, os::unix::fs::PermissionsExt};

use common::*;
use serde_json::json;
use tokio_tungstenite::tungstenite::{client::IntoClientRequest, Error, Message};

const GH: &str = r#"#!/bin/bash
echo "$*" >> "$HOME/gh.log"
case "$1 $2" in
  "auth login")
    printf '! First copy your one-time code: AB12-CD34\nOpen this URL to continue in your web browser: https://github.com/login/device\n' >&2
    while [ ! -f "$HOME/approve" ]; do sleep 0.1; done
    touch "$HOME/in" ;;
  "auth status")
    while [ -f "$HOME/slow" ]; do sleep 0.1; done
    [ -f "$HOME/in" ] || [ -f "$HOME/older" ] || { echo "You are not logged into any GitHub hosts." >&2; exit 1; }
    who=octo; [ -f "$HOME/in" ] || who=older
    echo "  ✓ Logged in to github.com account $who (hosts.yml)" ;;
  "auth logout")
    case "$*" in
      "auth logout --hostname github.com --user octo") rm -f "$HOME/in" "$HOME/approve" ;;
      "auth logout --hostname github.com --user older") rm -f "$HOME/older" ;;
      *) exit 1 ;;
    esac ;;
  "api user") echo '{"id":7,"login":"octo","name":"Octo Cat"}' ;;
  *) exit 1 ;;
esac
"#;

fn path_with_gh(sb: &Sandbox) -> String {
    let bin = sb.root.join("gh-bin");
    fs::create_dir_all(&bin).unwrap();
    fs::write(bin.join("gh"), GH).unwrap();
    fs::set_permissions(bin.join("gh"), fs::Permissions::from_mode(0o755)).unwrap();
    format!("{}:{}:{}", bin.display(), fake_bin().display(), std::env::var("PATH").unwrap())
}

#[tokio::test]
async fn github_signs_in_with_a_code_and_git_is_ready_after() {
    let sb = Sandbox::new("github");
    let d = sb.start_with(&[("PATH", &path_with_gh(&sb)), ("GIT_CONFIG_NOSYSTEM", "1")]);
    let mut c = d.client().await;

    let from = c.mark();
    c.send(json!({ "op": "login.start", "engine": "github" })).await;
    let code = c.wait_after(from, "the code", |m| m["op"] == "login" && m["state"] == "code").await;
    assert_eq!(
        (code["engine"].as_str(), code["code"].as_str(), code["url"].as_str()),
        (Some("github"), Some("AB12-CD34"), Some("https://github.com/login/device"))
    );

    fs::write(sb.home().join("approve"), "").unwrap();
    c.wait_after(from, "done", |m| m["op"] == "login" && m["state"] == "done").await;
    let st = c.wait_after(from, "the new status", |m| m["op"] == "engines" && m["github"]["loggedIn"] == true).await;
    assert_eq!(st["github"]["account"], "octo");
    let config = fs::read_to_string(sb.home().join(".gitconfig")).unwrap();
    assert!(config.contains("Octo Cat") && config.contains("7+octo@users.noreply.github.com"), "{config}");
    assert!(config.contains("!gh auth git-credential"), "{config}");

    fs::write(sb.home().join("older"), "").unwrap();
    let from = c.mark();
    c.send(json!({ "op": "login.signout", "engine": "github" })).await;
    c.wait_after(from, "disconnected", |m| m["op"] == "engines" && m["github"]["loggedIn"] == false).await;
}

#[tokio::test]
async fn a_slow_github_holds_back_no_other_login() {
    let sb = Sandbox::new("github-slow");
    let slow = sb.home().join("slow");
    fs::write(&slow, "").unwrap();
    fs::write(sb.home().join("in"), "").unwrap();
    let d = sb.start_with(&[("PATH", &path_with_gh(&sb))]);
    let mut c = d.client().await;
    let from = c.mark();
    for _ in 0..5 {
        c.send(json!({ "op": "engines.status" })).await;
    }
    let first = c.wait_after(from, "the logins without GitHub", |m| m["op"] == "engines").await;
    assert_eq!(first["engines"]["codex"]["installed"], true, "{first}");
    assert!(first.get("github").is_none(), "{first}");

    fs::remove_file(&slow).unwrap();
    c.wait_after(from, "GitHub once it answered", |m| m["op"] == "engines" && m["github"]["loggedIn"] == true).await;
    c.drain_for(std::time::Duration::from_millis(600)).await;
    let checks = fs::read_to_string(sb.home().join("gh.log")).unwrap().lines().filter(|l| l.starts_with("auth status")).count();
    assert!(checks <= 3, "{checks} checks for five questions");
}

#[tokio::test]
async fn an_author_already_set_stays_and_a_token_in_the_environment_is_named() {
    let sb = Sandbox::new("github-kept");
    fs::write(sb.home().join(".gitconfig"), "[user]\n\tname = Mine\n\temail = me@example.com\n").unwrap();
    fs::write(sb.home().join("approve"), "").unwrap();
    let path = path_with_gh(&sb);
    let d = sb.start_with(&[("PATH", &path)]);
    let mut c = d.client().await;
    let from = c.mark();
    c.send(json!({ "op": "login.start", "engine": "github" })).await;
    c.wait_after(from, "done", |m| m["op"] == "login" && m["state"] == "done").await;
    let config = fs::read_to_string(sb.home().join(".gitconfig")).unwrap();
    assert!(config.contains("me@example.com") && !config.contains("octo"), "{config}");
    d.stop();

    let d = sb.start_with(&[("PATH", &path), ("GH_TOKEN", "TEST-token")]);
    let mut c = d.client().await;
    let from = c.mark();
    c.send(json!({ "op": "login.start", "engine": "github" })).await;
    let failed = c.wait_after(from, "a refusal", |m| m["op"] == "login" && m["state"] == "failed").await;
    let error = failed["error"].as_str().unwrap();
    assert!(error.contains("GH_TOKEN is set") && !error.contains("TEST-token"), "{error}");
}

#[tokio::test]
async fn an_author_and_a_credential_helper_from_the_system_config_stay_in_effect() {
    let sb = Sandbox::new("github-system");
    let system = sb.root.join("system.gitconfig");
    fs::write(&system, "[user]\n\tname = Mine\n\temail = me@example.com\n[credential]\n\thelper = store\n").unwrap();
    fs::write(sb.home().join("approve"), "").unwrap();
    let d = sb.start_with(&[("PATH", &path_with_gh(&sb)), ("GIT_CONFIG_SYSTEM", system.to_str().unwrap())]);
    let mut c = d.client().await;
    let from = c.mark();
    c.send(json!({ "op": "login.start", "engine": "github" })).await;
    let done = c.wait_after(from, "done", |m| m["op"] == "login" && m["state"] == "done").await;
    assert!(done["warning"].is_null(), "{done}");
    assert!(!sb.home().join(".gitconfig").exists(), "nothing was missing, so nothing is written");
}

#[tokio::test]
async fn a_git_setup_that_fails_is_told_and_the_login_stays() {
    let sb = Sandbox::new("github-locked");
    fs::write(sb.home().join(".gitconfig.lock"), "").unwrap();
    fs::write(sb.home().join("approve"), "").unwrap();
    let d = sb.start_with(&[("PATH", &path_with_gh(&sb)), ("GIT_CONFIG_NOSYSTEM", "1")]);
    let mut c = d.client().await;
    let from = c.mark();
    c.send(json!({ "op": "login.start", "engine": "github" })).await;
    let done = c.wait_after(from, "done", |m| m["op"] == "login" && m["state"] == "done").await;
    assert!(done["warning"].as_str().is_some_and(|w| w.contains("git is not set up")), "{done}");
    c.wait_after(from, "connected", |m| m["op"] == "engines" && m["github"]["loggedIn"] == true).await;
}

#[tokio::test]
async fn disconnecting_also_ends_a_login_still_waiting_for_its_code() {
    let sb = Sandbox::new("github-pending");
    fs::write(sb.home().join("in"), "").unwrap();
    let d = sb.start_with(&[("PATH", &path_with_gh(&sb)), ("GIT_CONFIG_NOSYSTEM", "1")]);
    let mut c = d.client().await;
    let from = c.mark();
    c.send(json!({ "op": "login.start", "engine": "github" })).await;
    c.wait_after(from, "the code", |m| m["op"] == "login" && m["state"] == "code").await;
    c.send(json!({ "op": "login.signout", "engine": "github" })).await;
    c.wait_after(from, "the login ended", |m| m["op"] == "login" && m["state"] == "cancelled").await;
    c.wait_after(from, "disconnected", |m| m["op"] == "engines" && m["github"]["loggedIn"] == false).await;
    fs::write(sb.home().join("approve"), "").unwrap();
    tokio::time::sleep(std::time::Duration::from_millis(600)).await;
    assert!(!sb.home().join("in").exists(), "approving the old code connects nothing");
}

#[tokio::test]
async fn the_computer_answers_our_page_and_a_sessions_key_only() {
    let sb = Sandbox::new("computer");
    let d = sb.start_with(&[("YARD_BROWSER", "/nonexistent/chromium")]);
    let dial = |path: &str, origin: Option<String>| {
        let mut req = format!("ws://127.0.0.1:{}/computer/{path}", d.port).into_client_request().unwrap();
        if let Some(o) = origin {
            req.headers_mut().insert("origin", o.parse().unwrap());
        }
        tokio_tungstenite::connect_async(req)
    };
    let refused = |r: Result<_, Error>| matches!(r, Err(Error::Http(res)) if res.status() == 403);
    let ours = Some(format!("http://127.0.0.1:{}", d.port));
    assert!(refused(dial("screen", None).await.map(|_| ())), "a local process");
    assert!(refused(dial("screen?control=true", Some("https://evil.example".into())).await.map(|_| ())), "another page");
    let mut rebound = format!("ws://127.0.0.1:{}/computer/screen?control=true", d.port).into_client_request().unwrap();
    rebound.headers_mut().insert("host", format!("evil.example:{}", d.port).parse().unwrap());
    rebound.headers_mut().insert("origin", format!("http://evil.example:{}", d.port).parse().unwrap());
    assert!(refused(tokio_tungstenite::connect_async(rebound).await.map(|_| ())), "a page whose name was pointed here");
    assert!(refused(dial("cdp?key=nope", None).await.map(|_| ())), "a wrong key");
    assert!(refused(dial("cdp", ours.clone()).await.map(|_| ())), "CDP is not for pages");
    let (mut ws, _) = dial("screen", ours).await.expect("our page");
    use futures_util::StreamExt;
    match ws.next().await {
        Some(Ok(Message::Close(Some(frame)))) => assert!(frame.reason.contains("not installed"), "{}", frame.reason),
        other => panic!("{other:?}"),
    }
}
