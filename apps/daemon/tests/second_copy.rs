mod common;
use common::*;
use serde_json::json;
use std::process::{Command, Output, Stdio};
use std::time::{Duration, Instant};

fn another_yardd(sb: &Sandbox, port: u16, args: &[&str]) -> Output {
    let mut child = Command::new(env!("CARGO_BIN_EXE_yardd"))
        .args(args)
        .current_dir(&sb.root)
        .env("YARD_PORT", port.to_string())
        .env("YARD_DATA_DIR", sb.data())
        .env("YARD_ROOT", repo_root())
        .env("HOME", sb.home())
        .env("PATH", format!("{}:{}", fake_bin().display(), std::env::var("PATH").unwrap_or_default()))
        .env("FAKE_CODEX_DIR", sb.fake_state())
        .env("YARD_SIDECAR", fake_bin().join("claude"))
        .env_remove("YARD_BIND")
        .env_remove("YARD_ALLOW_ORIGIN")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let deadline = Instant::now() + Duration::from_secs(20);
    while child.try_wait().unwrap().is_none() && Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(20));
    }
    let _ = child.kill();
    child.wait_with_output().unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_second_yardd_on_the_same_data_leaves_the_running_one_alone() {
    let sb = Sandbox::new("second-copy");
    let d = sb.start();
    let mut c = d.client().await;
    let sid = c.create(&sb.folder("proj"), "TEST [slow]", json!({})).await;
    c.wait_event(&sid, "turn_started", 0).await;

    for (port, args, said) in [
        (d.port, &[][..], "cannot listen on"),
        (free_port(), &[], "another yardd is already running on"),
        (d.port, &["--help"], "does not know `--help`"),
        (free_port(), &["status"], "does not know `status`"),
    ] {
        let out = another_yardd(&sb, port, args);
        let err = String::from_utf8_lossy(&out.stderr);
        assert_eq!(out.status.code(), Some(1), "{args:?}: {err}");
        assert!(err.contains(said), "{args:?}: {err}");
    }
    let version = another_yardd(&sb, d.port, &["--version"]);
    assert!(version.status.success());
    let version = String::from_utf8_lossy(&version.stdout).trim().to_string();
    assert!(http_get(d.port, "/health").unwrap().ends_with(&version), "{version}");

    c.drain_for(Duration::from_millis(300)).await;
    assert!(!d.log_text().contains("lost the connection to the keeper"), "{}", d.log_text());
    assert_eq!(c.statuses(&sid).last().map(String::as_str), Some("running"));
    let from = c.next_seq(&sid);
    c.send(json!({ "op": "session.interrupt", "sessionId": sid })).await;
    assert_eq!(c.wait_turn_done(&sid, from).await["status"], "interrupted");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_yardd_started_while_the_old_one_is_leaving_takes_over() {
    let sb = Sandbox::new("handover");
    let old = sb.start();
    let leaving = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(1500));
        old.stop();
    });
    let new = sb.start();
    leaving.join().unwrap();
    assert!(http_get(new.port, "/health").unwrap().contains("yardd "));
}
