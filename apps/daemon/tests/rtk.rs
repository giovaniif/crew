mod common;

use common::*;
use serde_json::json;

#[tokio::test]
async fn rtk_is_set_up_when_an_engine_starts() {
    let sb = Sandbox::new("rtk");
    let bin = sb.root.join("bin");
    std::fs::create_dir_all(&bin).unwrap();
    let rtk = bin.join("rtk");
    std::fs::write(&rtk, "#!/bin/sh\necho \"$*\" >> \"$FAKE_CODEX_DIR/rtk.log\"\n").unwrap();
    std::fs::set_permissions(&rtk, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
    std::fs::write(bin.join("rtk.crew"), "").unwrap();
    let path = format!("{}:{}:{}", bin.display(), fake_bin().display(), std::env::var("PATH").unwrap_or_default());
    let daemon = sb.start_with(&[("PATH", &path), ("CREW_RTK", "")]);
    let mut c = daemon.client().await;
    let sid = c.create(&sb.folder("repo"), "hello", json!({})).await;
    c.wait_turn_done(&sid, 0).await;
    let ran = std::fs::read_to_string(sb.fake_state().join("rtk.log")).unwrap();
    assert!(ran.lines().any(|l| l == "init -g --codex"), "{ran}");
    let turns = std::fs::read_to_string(sb.fake_state().join("turn-inputs.jsonl")).unwrap();
    assert!(turns.contains("rtk/codex/default.db"), "{turns}");
}

#[tokio::test]
async fn an_rtk_that_crew_did_not_install_is_left_alone() {
    let sb = Sandbox::new("rtk-foreign");
    let bin = sb.root.join("bin");
    std::fs::create_dir_all(&bin).unwrap();
    let rtk = bin.join("rtk");
    std::fs::write(&rtk, "#!/bin/sh\necho \"$*\" >> \"$FAKE_CODEX_DIR/rtk.log\"\n").unwrap();
    std::fs::set_permissions(&rtk, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
    let path = format!("{}:{}:{}", bin.display(), fake_bin().display(), std::env::var("PATH").unwrap_or_default());
    let daemon = sb.start_with(&[("PATH", &path), ("CREW_RTK", "")]);
    let mut c = daemon.client().await;
    let sid = c.create(&sb.folder("repo"), "hello", json!({})).await;
    c.wait_turn_done(&sid, 0).await;
    assert!(!sb.fake_state().join("rtk.log").exists());
}

#[tokio::test]
async fn nothing_is_set_up_when_rtk_is_turned_off() {
    let sb = Sandbox::new("rtk-off");
    let bin = sb.root.join("bin");
    std::fs::create_dir_all(&bin).unwrap();
    let rtk = bin.join("rtk");
    std::fs::write(&rtk, "#!/bin/sh\necho \"$*\" >> \"$FAKE_CODEX_DIR/rtk.log\"\n").unwrap();
    std::fs::set_permissions(&rtk, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
    let path = format!("{}:{}:{}", bin.display(), fake_bin().display(), std::env::var("PATH").unwrap_or_default());
    let daemon = sb.start_with(&[("PATH", &path), ("CREW_RTK", "off")]);
    let mut c = daemon.client().await;
    let sid = c.create(&sb.folder("repo"), "hello", json!({})).await;
    c.wait_turn_done(&sid, 0).await;
    assert!(!sb.fake_state().join("rtk.log").exists());
}

#[tokio::test]
async fn savings_are_listed_per_subscription() {
    let sb = Sandbox::new("rtk-savings");
    let bin = sb.root.join("bin");
    std::fs::create_dir_all(&bin).unwrap();
    let rtk = bin.join("rtk");
    let report = r#"{"summary":{"total_commands":3,"total_input":1000,"total_output":250,"total_saved":750}}"#;
    let shared = r#"{"summary":{"total_commands":1,"total_input":40,"total_output":10,"total_saved":30}}"#;
    std::fs::write(&rtk, format!("#!/bin/sh\ncase \"$RTK_DB_PATH\" in */rtk/codex/*.db) echo '{report}';; '') echo '{shared}';; esac\n")).unwrap();
    std::fs::set_permissions(&rtk, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
    std::fs::create_dir_all(sb.data().join("rtk/codex")).unwrap();
    std::fs::write(sb.data().join("rtk/codex/default.db"), "").unwrap();
    let path = format!("{}:{}:{}", bin.display(), fake_bin().display(), std::env::var("PATH").unwrap_or_default());
    let daemon = sb.start_with(&[("PATH", &path)]);
    let mut c = daemon.client().await;
    c.send(json!({ "op": "account.add", "engine": "codex", "name": "Work" })).await;
    let accounts = c.wait_for("the new account", |m| m["op"] == "accounts" && m["accounts"].as_array().is_some_and(|l| !l.is_empty())).await;
    let work = accounts["accounts"][0]["id"].as_str().unwrap().to_string();
    for account in [work.as_str(), "gone"] {
        std::fs::write(sb.data().join(format!("rtk/codex/{account}.db")), "").unwrap();
    }
    c.send(json!({ "op": "rtk.savings", "ref": "a" })).await;
    let got = c.wait_for("the savings", |m| m["op"] == "rtk.savings").await;
    assert_eq!((&got["ref"], &got["installed"]), (&json!("a"), &json!(true)), "{got}");
    let rows = got["rows"].as_array().unwrap();
    let listed: Vec<_> = rows.iter().map(|row| (row["engine"].as_str().unwrap(), row["account"].as_str().unwrap())).collect();
    assert!(listed.contains(&("codex", work.as_str())) && listed.contains(&("codex", "default")), "{got}");
    assert!(!listed.iter().any(|(_, account)| *account == "gone"), "{got}");
    assert!(rows.contains(&json!({ "engine": "codex", "account": "default", "commands": 3, "input": 1000, "output": 250, "saved": 750 })), "{got}");
    assert_eq!(rows.last().unwrap(), &json!({ "engine": "", "account": "default", "commands": 1, "input": 40, "output": 10, "saved": 30 }));
}
