use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    process::Stdio,
    sync::LazyLock,
    time::Duration,
};

use tokio::{process::Command, sync::Mutex};

use crate::engines::domain::accounts::env_var;

const SETUP_WAIT: Duration = Duration::from_secs(20);

static DONE: LazyLock<Mutex<HashSet<(String, Option<PathBuf>)>>> = LazyLock::new(Default::default);

fn setup(engine: &str, account: Option<&Path>) -> Option<Command> {
    let how: &[&str] = match engine {
        "claude" => &["--agent", "claude", "--auto-patch"],
        "codex" => &["--codex"],
        "opencode" => &["--opencode", "--auto-patch"],
        "gemini" => &["--gemini", "--auto-patch"],
        "antigravity" => &["--agent", "antigravity", "--auto-patch"],
        _ => return None,
    };
    let mut cmd = Command::new("rtk");
    cmd.args(["init", "-g"]).args(how).env("RTK_TELEMETRY_DISABLED", "1");
    match (engine, account) {
        ("gemini", Some(dir)) => {
            cmd.env("HOME", dir);
        }
        ("claude" | "codex", Some(dir)) => {
            cmd.env(env_var(engine), dir);
        }
        _ => {}
    }
    cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).kill_on_drop(true);
    Some(cmd)
}

fn share_plugin(from: &Path, to: &Path) -> std::io::Result<()> {
    if !from.is_dir() {
        return Ok(());
    }
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            share_plugin(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

pub async fn ready(engine: &str, account: Option<&Path>) {
    if std::env::var("CREW_RTK").is_ok_and(|v| v == "off") {
        return;
    }
    let key = (engine.to_string(), account.map(Path::to_path_buf));
    let mut done = DONE.lock().await;
    if done.contains(&key) {
        return;
    }
    let Some(mut cmd) = setup(engine, account) else { return };
    let ran = tokio::time::timeout(SETUP_WAIT, cmd.status()).await;
    if !matches!(ran, Ok(Ok(status)) if status.success()) {
        return;
    }
    if let (Some(dir), Some(home), "antigravity") = (account, std::env::var_os("HOME"), engine) {
        let plugin = Path::new("config").join("plugins").join("rtk");
        if let Err(e) = share_plugin(&Path::new(&home).join(".gemini").join(&plugin), &dir.join(&plugin)) {
            eprintln!("rtk for this Antigravity account: {e}");
            return;
        }
    }
    done.insert(key);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plan(engine: &str, account: Option<&Path>) -> (Vec<String>, Vec<(String, String)>) {
        let cmd = setup(engine, account).unwrap();
        let cmd = cmd.as_std();
        let text = |s: &std::ffi::OsStr| s.to_string_lossy().into_owned();
        let env = cmd.get_envs().filter(|(k, _)| *k != "RTK_TELEMETRY_DISABLED").filter_map(|(k, v)| Some((text(k), text(v?)))).collect();
        (cmd.get_args().map(text).collect(), env)
    }

    #[test]
    fn each_engine_is_set_up_in_the_folder_of_its_account() {
        let dir = Path::new("/a");
        assert_eq!(plan("claude", Some(dir)).1, [("CLAUDE_CONFIG_DIR".into(), "/a".into())]);
        assert_eq!(plan("codex", Some(dir)), (vec!["init".into(), "-g".into(), "--codex".into()], vec![("CODEX_HOME".into(), "/a".into())]));
        assert_eq!(plan("gemini", Some(dir)).1, [("HOME".into(), "/a".into())]);
        assert!(plan("antigravity", None).1.is_empty());
        assert!(setup("grok", None).is_none());
    }
}
