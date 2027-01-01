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
    let path = format!("{}:{}:{}", bin.display(), fake_bin().display(), std::env::var("PATH").unwrap_or_default());
    let daemon = sb.start_with(&[("PATH", &path), ("CREW_RTK", "")]);
    let mut c = daemon.client().await;
    let sid = c.create(&sb.folder("repo"), "hello", json!({})).await;
    c.wait_turn_done(&sid, 0).await;
    let ran = std::fs::read_to_string(sb.fake_state().join("rtk.log")).unwrap();
    assert!(ran.lines().any(|l| l == "init -g --codex"), "{ran}");
}
