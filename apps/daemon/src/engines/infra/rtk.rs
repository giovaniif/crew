use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    process::Stdio,
    sync::{Arc, LazyLock},
    time::{Duration, Instant},
};

use tokio::{process::Command, sync::Mutex};

use serde_json::{json, Value};

use crate::engines::domain::accounts::env_var;

const SETUP_WAIT: Duration = Duration::from_secs(20);

const RETRY_AFTER: Duration = Duration::from_secs(10 * 60);

enum Setup {
    Done,
    Failed(Instant),
}

type Slot = Arc<Mutex<Option<Setup>>>;

static SETUPS: LazyLock<std::sync::Mutex<HashMap<(String, Option<PathBuf>), Slot>>> = LazyLock::new(Default::default);

fn setup(engine: &str, account: Option<&Path>) -> Option<Command> {
    let how: &[&str] = match engine {
        "codex" => &["--codex"],
        "opencode" => &["--opencode"],
        "gemini" => &["--gemini", "--auto-patch"],
        "antigravity" => &["--agent", "antigravity", "--auto-patch"],
        _ => return None,
    };
    let mut cmd = Command::new("rtk");
    cmd.args(["init", "-g"]).args(how).env("RTK_TELEMETRY_DISABLED", "1");
    if engine == "opencode" {
        cmd.env(env_var("claude"), records().join("opencode-setup"));
    }
    match (engine, account) {
        ("gemini", Some(dir)) => {
            cmd.env("HOME", dir);
        }
        ("codex", Some(dir)) => {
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

const DB_VAR: &str = "RTK_DB_PATH";
const SHARED: &str = "default";

fn records() -> PathBuf {
    crate::platform::paths::data_dir().join("rtk")
}

fn off() -> bool {
    std::env::var("CREW_RTK").is_ok_and(|v| v == "off")
}

pub fn record(cmd: &mut Command, engine: &str, account: &str) {
    if !off() && setup(engine, None).is_some() {
        cmd.env(DB_VAR, records().join(engine).join(format!("{account}.db"))).env("RTK_TELEMETRY_DISABLED", "1");
    }
}

fn kept(root: &Path) -> Vec<(String, String, PathBuf)> {
    let list = |dir: &Path| fs::read_dir(dir).into_iter().flatten().filter_map(Result::ok).map(|e| e.path()).collect::<Vec<_>>();
    let name = |p: &Path| p.file_stem().map(|s| s.to_string_lossy().into_owned());
    let mut all: Vec<_> = list(root)
        .iter()
        .flat_map(|engine| list(engine))
        .filter(|db| db.extension().is_some_and(|x| x == "db"))
        .filter_map(|db| Some((name(db.parent()?)?, name(&db)?, db.clone())))
        .collect();
    all.sort();
    all
}

fn row(engine: &str, account: &str, report: &[u8]) -> Option<Value> {
    let report: Value = serde_json::from_slice(report).ok()?;
    let n = |field: &str| report["summary"][field].as_u64();
    let commands = n("total_commands").filter(|c| *c > 0)?;
    Some(json!({
        "engine": engine,
        "account": account,
        "commands": commands,
        "input": n("total_input")?,
        "output": n("total_output")?,
        "saved": n("total_saved")?,
    }))
}

async fn gain(db: Option<&Path>) -> Option<Vec<u8>> {
    let mut cmd = Command::new("rtk");
    cmd.args(["gain", "-f", "json"]).env("RTK_TELEMETRY_DISABLED", "1").env_remove(DB_VAR);
    if let Some(db) = db {
        cmd.env(DB_VAR, db);
    }
    cmd.stdin(Stdio::null()).stderr(Stdio::null()).kill_on_drop(true);
    let out = tokio::time::timeout(SETUP_WAIT, cmd.output()).await.ok()?.ok()?;
    out.status.success().then_some(out.stdout)
}

pub async fn savings(listed: impl Fn(&str, &str) -> bool) -> Value {
    let Some(shared) = gain(None).await else { return json!({ "installed": false, "rows": [] }) };
    let mut rows = Vec::new();
    let accounts: Vec<_> = kept(&records()).into_iter().filter(|(engine, account, _)| account == SHARED || listed(engine, account)).collect();
    let reports = futures_util::future::join_all(accounts.iter().map(|(_, _, db)| gain(Some(db)))).await;
    for ((engine, account, _), report) in accounts.iter().zip(reports) {
        rows.extend(report.and_then(|report| row(engine, account, &report)));
    }
    rows.extend(row("", SHARED, &shared));
    json!({ "installed": true, "rows": rows })
}

fn found(bin: &str) -> Option<PathBuf> {
    std::env::var_os("PATH").and_then(|path| std::env::split_paths(&path).map(|dir| dir.join(bin)).find(|file| file.is_file()))
}

fn ours() -> bool {
    let asked = std::env::var("CREW_RTK").is_ok_and(|v| v == "on");
    found("rtk").is_some_and(|bin| asked || bin.with_extension("crew").is_file())
}

async fn answers_gain() -> bool {
    let mut cmd = Command::new("rtk");
    cmd.args(["gain", "--help"]).env("RTK_TELEMETRY_DISABLED", "1");
    cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).kill_on_drop(true);
    matches!(tokio::time::timeout(SETUP_WAIT, cmd.status()).await, Ok(Ok(status)) if status.success())
}

pub async fn ready(engine: &str, account: Option<&Path>) {
    if off() || !ours() || (engine == "opencode" && found("opencode").is_none()) {
        return;
    }
    if engine == "antigravity" && account.is_some() && !run_slot("antigravity", None).await {
        return;
    }
    run_slot(engine, account).await;
}

async fn run_slot(engine: &str, account: Option<&Path>) -> bool {
    let key = (engine.to_string(), account.map(Path::to_path_buf));
    let slot = SETUPS.lock().unwrap().entry(key).or_default().clone();
    let mut state = slot.lock().await;
    match *state {
        Some(Setup::Done) => return true,
        Some(Setup::Failed(at)) if at.elapsed() < RETRY_AFTER => return false,
        _ => {}
    }
    let ok = set_up(engine, account).await;
    *state = Some(if ok { Setup::Done } else { Setup::Failed(Instant::now()) });
    ok
}

async fn set_up(engine: &str, account: Option<&Path>) -> bool {
    if let (Some(dir), Some(home), "antigravity") = (account, std::env::var_os("HOME"), engine) {
        let plugin = Path::new("config").join("plugins").join("rtk");
        if let Err(e) = share_plugin(&Path::new(&home).join(".gemini").join(&plugin), &dir.join(&plugin)) {
            eprintln!("rtk for this Antigravity account: {e}");
            return false;
        }
        return true;
    }
    let Some(mut cmd) = setup(engine, account) else { return false };
    if !answers_gain().await {
        return false;
    }
    let ran = tokio::time::timeout(SETUP_WAIT, cmd.status()).await;
    matches!(ran, Ok(Ok(status)) if status.success())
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
    fn a_report_becomes_a_row_and_an_empty_one_does_not() {
        let report = br#"{"summary":{"total_commands":2,"total_input":900,"total_output":100,"total_saved":800}}"#;
        assert_eq!(row("codex", "default", report).unwrap()["saved"], 800);
        assert!(row("codex", "default", br#"{"summary":{"total_commands":0}}"#).is_none());
        assert!(row("codex", "default", b"nonsense").is_none());
    }

    #[test]
    fn each_engine_is_set_up_in_the_folder_of_its_account() {
        let dir = Path::new("/a");
        assert!(setup("claude", Some(dir)).is_none());
        assert_eq!(plan("codex", Some(dir)), (vec!["init".into(), "-g".into(), "--codex".into()], vec![("CODEX_HOME".into(), "/a".into())]));
        assert_eq!(plan("gemini", Some(dir)).1, [("HOME".into(), "/a".into())]);
        assert!(plan("antigravity", None).1.is_empty());
        let (args, env) = plan("opencode", None);
        assert!(!args.contains(&"--auto-patch".to_string()));
        assert!(env.iter().any(|(k, v)| k == "CLAUDE_CONFIG_DIR" && v.ends_with("opencode-setup")), "{env:?}");
        assert!(setup("grok", None).is_none());
    }
}
