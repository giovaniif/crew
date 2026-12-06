//! Design sub-sessions (docs/VISUAL_TOOLS.md, W1): a Claude session that
//! makes a Claude Design project for another session, its `parent`.
//!
//! It runs in the parent's folder (it changes no code there, so the folder is
//! not taken from the parent) with Claude Code's artifact tools on (the
//! sidecar's `design` start option). The sidecar reports the project's
//! claude.ai link and each publish (`{ type: "design" }` lines). The frames
//! Crew shows are plain HTML the session writes to `frames_dir`; after each
//! publish, and when a turn ends, yardd copies them into its data folder as a
//! numbered round, so a later round never overwrites what was reviewed.
//!
//! `Meta::design` holds what the windows show:
//! `{ url?, title?, updatedAt?, version?, expected?, rounds: [{ round, at, version?, frames: [{ name, bytes }] }] }`.
//! Whether an account can design at all is read with its models, without a
//! turn (`claude::refresh_models`), and kept with them.

use std::{
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};

use anyhow::{bail, Context, Result};
use serde_json::{json, Value};
use tokio::sync::mpsc;

use crate::state::{App, Meta};

pub const KIND: &str = "design";
/// A design session's model unless the request names one: Claude's best at taste.
const MODEL: &str = "claude-opus-5-5";
const EFFORT: &str = "high";
/// What one frame may weigh, and how many one round keeps: frames are
/// single screens, and a runaway session must not fill the disk.
const MAX_FRAME_BYTES: u64 = 2 * 1024 * 1024;
const MAX_FRAMES: usize = 40;

pub fn is_design(meta: &Meta) -> bool {
    meta.kind.as_deref() == Some(KIND)
}

/// Where the session writes its frames: inside its folder, so Claude Code
/// edits it without asking, and so the parent can read them by path.
pub fn frames_dir(meta: &Meta) -> PathBuf {
    Path::new(&meta.cwd).join(".crew").join("design").join(&meta.id)
}

fn rounds_dir(sid: &str) -> PathBuf {
    crate::store::data_dir().join("design").join(sid)
}

/// The sidecar's `start` option for a design session.
pub fn start_option(meta: &Meta) -> Value {
    if !is_design(meta) {
        return Value::Null;
    }
    json!({ "frames": frames_dir(meta).to_string_lossy() })
}

/// `.crew/` holds Crew's files for the repo, never the repo's own: it ignores
/// itself, so `git status` stays clean without touching `.gitignore`.
fn prepare_frames_dir(dir: &Path) -> Result<()> {
    std::fs::create_dir_all(dir).with_context(|| format!("could not make {}", dir.display()))?;
    if let Some(crew) = dir.ancestors().nth(2) {
        let ignore = crew.join(".gitignore");
        if !ignore.exists() {
            std::fs::write(&ignore, "*\n").with_context(|| format!("could not write {}", ignore.display()))?;
        }
    }
    Ok(())
}

/// The first message: the brief, then what the asking session said about it.
fn first_message(parent: Option<&Meta>, msg: &Value) -> String {
    let mut text = String::new();
    if let Some(p) = parent {
        text.push_str(&format!("Design brief from the session \"{}\" ({}):\n\n", p.title, crate::engines::name(&p.engine)));
    }
    text.push_str(msg["brief"].as_str().unwrap_or("").trim());
    let list = |key: &str| -> Vec<String> {
        msg[key].as_array().map(|l| l.iter().filter_map(|v| v.as_str()).map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect()).unwrap_or_default()
    };
    let mut extra = Vec::new();
    let screens = list("screens");
    if !screens.is_empty() {
        extra.push(format!("Screens: {}", screens.join(", ")));
    }
    let sizes = list("sizes");
    if !sizes.is_empty() {
        extra.push(format!("Sizes: {}", sizes.join(", ")));
    }
    if let Some(n) = msg["directions"].as_u64().filter(|n| *n > 0) {
        extra.push(format!("Directions: {n}, as A, B, C…"));
    }
    let files = list("files");
    if !files.is_empty() {
        extra.push(format!("Read first: {}", files.join(", ")));
    }
    if !extra.is_empty() {
        text.push_str("\n\n");
        text.push_str(&extra.join("\n"));
    }
    text
}

/// Frames the brief asks for: one per direction and size.
fn expected_frames(msg: &Value) -> Option<u64> {
    let directions = msg["directions"].as_u64().filter(|n| *n > 0)?;
    let sizes = msg["sizes"].as_array().map(|l| l.len() as u64).filter(|n| *n > 0).unwrap_or(1);
    Some(directions * sizes)
}

/// `design.start { sessionId?, cwd?, brief, account?, model?, effort?, title?, screens?, sizes?, directions?, files? }`:
/// a design session for `sessionId` (in its folder and branch), or on its
/// own in `cwd`. Answers `created` like `session.create`.
pub async fn start(app: &Arc<App>, direct: Option<&mpsc::UnboundedSender<String>>, msg: &Value) -> Result<String> {
    let parent = match msg["sessionId"].as_str().filter(|s| !s.is_empty()) {
        Some(id) => Some(app.meta(id).context("no such session")?),
        None => None,
    };
    let cwd = match &parent {
        Some(p) => p.cwd.clone(),
        None => msg["cwd"].as_str().filter(|s| !s.is_empty()).context("missing `cwd`")?.to_string(),
    };
    if !Path::new(&cwd).is_dir() {
        bail!("{cwd} is not a folder");
    }
    let brief = msg["brief"].as_str().unwrap_or("").trim();
    if brief.is_empty() {
        bail!("the brief is empty");
    }
    let account = msg["account"].as_str().filter(|s| !s.is_empty()).unwrap_or(crate::accounts::DEFAULT);
    app.accounts.check("claude", account)?;
    if available(app, account) == Some(false) {
        bail!("{} cannot make Claude Design projects", account_name(app, account));
    }
    let model = msg["model"].as_str().filter(|s| !s.is_empty()).unwrap_or(MODEL);
    let effort = msg["effort"].as_str().filter(|s| !s.is_empty()).unwrap_or(EFFORT);
    let title = match msg["title"].as_str().map(str::trim).filter(|s| !s.is_empty()) {
        Some(t) => t.to_string(),
        None => format!("{}: design", crate::ws::title_from(brief.lines().next().unwrap_or(""))),
    };
    let worktree = parent.as_ref().and_then(|p| match (p.branch.clone(), p.repo.clone()) {
        (Some(branch), Some(repo)) => Some(crate::state::Worktree { branch, repo }),
        _ => None,
    });
    let text = first_message(parent.as_ref(), msg);
    // Not exclusive: the parent keeps working in the folder, and this one
    // writes only under `.crew/`.
    let sid = app.insert_session("claude", model, effort, &cwd, &title, worktree, false, account, None, None)?;
    let expected = expected_frames(msg);
    app.update_meta(&sid, |m| {
        m.kind = Some(KIND.into());
        m.parent = parent.as_ref().map(|p| p.id.clone());
        m.title_source = Some("user".into());
        // Writing its frames is the session's job; anything else still asks.
        m.permission = "acceptEdits".into();
        if let Some(p) = &parent {
            m.group = p.group.clone();
        }
        m.design = Some(json!({ "rounds": [], "expected": expected }));
    });
    if let Some(meta) = app.meta(&sid) {
        if let Err(e) = prepare_frames_dir(&frames_dir(&meta)) {
            app.emit(&sid, json!({ "type": "note", "text": format!("{e:#}") }));
        }
    }
    if let Some(p) = &parent {
        app.emit(&p.id, json!({ "type": "note", "text": "Started a Claude design sub-session.", "session": sid }));
        app.emit(&sid, json!({ "type": "note", "text": format!("Designing for \"{}\".", p.title), "session": p.id }));
    }
    remember(&repo_key(parent.as_ref().map(|p| p as &Meta), &cwd), account);
    if let Some(direct) = direct {
        let mut created = json!({ "op": "created", "sessionId": sid });
        if !msg["ref"].is_null() {
            created["ref"] = msg["ref"].clone();
        }
        let _ = direct.send(created.to_string());
    }
    crate::sessions::begin(app, &sid, &text, &[], None).await;
    Ok(sid)
}

/// A `{ type: "design" }` line from the session's sidecar.
pub fn line(app: &Arc<App>, sid: &str, msg: &Value) {
    if let Some(link) = msg.get("link").filter(|l| l.is_object()) {
        let Some(url) = link["url"].as_str().filter(|u| is_artifact_url(u)) else { return };
        app.update_meta(sid, |m| {
            let d = m.design.get_or_insert_with(|| json!({ "rounds": [] }));
            d["url"] = json!(url);
            if let Some(t) = link["title"].as_str().filter(|t| !t.is_empty()) {
                d["title"] = json!(t);
            }
            if let Some(at) = link["updatedAt"].as_str() {
                d["updatedAt"] = json!(at);
            }
        });
    } else if let Some(published) = msg.get("published").filter(|p| p.is_object()) {
        let url = published["url"].as_str().filter(|u| is_artifact_url(u)).map(str::to_string);
        let version = published["version"].as_str().map(str::to_string);
        app.update_meta(sid, |m| {
            let d = m.design.get_or_insert_with(|| json!({ "rounds": [] }));
            if let Some(url) = &url {
                d["url"] = json!(url);
            }
            if let Some(v) = &version {
                d["version"] = json!(v);
            }
        });
        capture_later(app, sid);
    }
}

/// The sidecar checks this too; yardd does not trust a line to be a link it may show.
fn is_artifact_url(url: &str) -> bool {
    url.strip_prefix("https://claude.ai/artifact/")
        .is_some_and(|id| !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'))
}

/// A design session's turn ended: frames it wrote without publishing count too.
pub fn turn_ended(app: &Arc<App>, sid: &str) {
    if app.meta(sid).is_some_and(|m| is_design(&m)) {
        capture_later(app, sid);
    }
}

fn capture_later(app: &Arc<App>, sid: &str) {
    let (app, sid) = (app.clone(), sid.to_string());
    tokio::task::spawn_blocking(move || {
        if let Err(e) = capture(&app, &sid) {
            eprintln!("yardd: design frames for {sid}: {e:#}");
        }
    });
}

/// One capture at a time: two at once would both see the same change and
/// make two rounds of it.
static CAPTURING: Mutex<()> = Mutex::new(());

/// The frames as they are now, by name, when they differ from the last round.
pub fn capture(app: &Arc<App>, sid: &str) -> Result<Option<u64>> {
    let _one = CAPTURING.lock().unwrap_or_else(|e| e.into_inner());
    let Some(meta) = app.meta(sid).filter(is_design) else { return Ok(None) };
    let dir = frames_dir(&meta);
    let Ok(entries) = std::fs::read_dir(&dir) else { return Ok(None) };
    let mut frames: Vec<(String, Vec<u8>)> = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if !frame_name_ok(&name) {
            continue;
        }
        // Not a link out of the folder.
        let Ok(kind) = entry.file_type() else { continue };
        if !kind.is_file() || entry.metadata().map(|m| m.len() > MAX_FRAME_BYTES).unwrap_or(true) {
            continue;
        }
        if let Ok(bytes) = std::fs::read(entry.path()) {
            frames.push((name, bytes));
        }
    }
    frames.sort_by(|a, b| a.0.cmp(&b.0));
    frames.truncate(MAX_FRAMES);
    if frames.is_empty() {
        return Ok(None);
    }
    let design = meta.design.clone().unwrap_or_else(|| json!({ "rounds": [] }));
    let rounds = design["rounds"].as_array().cloned().unwrap_or_default();
    let last = rounds.last().and_then(|r| r["round"].as_u64()).unwrap_or(0);
    if last > 0 {
        let before = rounds_dir(sid).join(format!("r{last}"));
        let names: Vec<&str> = rounds.last().and_then(|r| r["frames"].as_array()).map(|l| l.iter().filter_map(|f| f["name"].as_str()).collect()).unwrap_or_default();
        let same = names.len() == frames.len()
            && frames.iter().all(|(name, bytes)| names.contains(&name.as_str()) && std::fs::read(before.join(name)).is_ok_and(|b| &b == bytes));
        if same {
            return Ok(None);
        }
    }
    let round = last + 1;
    let into = rounds_dir(sid).join(format!("r{round}"));
    std::fs::create_dir_all(&into).with_context(|| format!("could not make {}", into.display()))?;
    for (name, bytes) in &frames {
        std::fs::write(into.join(name), bytes)?;
    }
    let entry = json!({
        "round": round,
        "at": crate::state::now_ms(),
        "version": design["version"],
        "frames": frames.iter().map(|(name, bytes)| json!({ "name": name, "bytes": bytes.len() })).collect::<Vec<_>>(),
    });
    app.update_meta(sid, |m| {
        let d = m.design.get_or_insert_with(|| json!({ "rounds": [] }));
        if !d["rounds"].is_array() {
            d["rounds"] = json!([]);
        }
        if let Some(list) = d["rounds"].as_array_mut() {
            list.push(entry);
        }
    });
    Ok(Some(round))
}

/// A frame's file name: `<name>.html`, nothing that leaves the folder.
fn frame_name_ok(name: &str) -> bool {
    name.len() <= 120
        && name.ends_with(".html")
        && !name.starts_with('.')
        && name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | ' '))
}

/// `design.frame { sessionId, round, name }`: one captured frame's HTML.
fn frame(sid: &str, round: u64, name: &str) -> Result<String> {
    if !frame_name_ok(name) || round == 0 {
        bail!("no such frame");
    }
    let path = rounds_dir(sid).join(format!("r{round}")).join(name);
    std::fs::read_to_string(&path).map_err(|_| anyhow::anyhow!("no such frame"))
}

// Accounts.

fn account_name(app: &App, account: &str) -> String {
    if account == crate::accounts::DEFAULT {
        return "Default".into();
    }
    app.accounts.all().into_iter().find(|a| a.id == account).map(|a| a.name).unwrap_or_else(|| account.to_string())
}

/// Whether the account can make Claude Design projects, from its last models
/// read; `None` until one has answered.
pub fn available(app: &App, account: &str) -> Option<bool> {
    app.claude_models.lock().unwrap()[account]["design"].as_bool()
}

fn choices_file() -> PathBuf {
    crate::store::data_dir().join("design-accounts.json")
}

/// The repository a session works in: its checkout, not the worktree.
fn repo_key(meta: Option<&Meta>, cwd: &str) -> String {
    meta.and_then(|m| m.repo.clone()).unwrap_or_else(|| cwd.to_string())
}

fn remember(repo: &str, account: &str) {
    let file = choices_file();
    let mut all: Value = std::fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).filter(Value::is_object).unwrap_or_else(|| json!({}));
    all[repo] = json!(account);
    let tmp = file.with_extension("json.tmp");
    if std::fs::write(&tmp, all.to_string()).is_ok() {
        let _ = std::fs::rename(&tmp, file);
    }
}

fn remembered(repo: &str) -> Option<String> {
    let all: Value = std::fs::read(choices_file()).ok().and_then(|b| serde_json::from_slice(&b).ok())?;
    all[repo].as_str().map(str::to_string)
}

/// How much of the account's plan is used, by its tighter window (0 to 1).
fn used(app: &App, account: &str) -> Option<f64> {
    let usage = app.usage.lock().unwrap();
    let kept = if account == crate::accounts::DEFAULT { &usage["claude"] } else { &usage["accounts"][account] };
    let windows = &kept["windows"];
    ["five_hour", "seven_day"].iter().filter_map(|w| windows[*w]["utilization"].as_f64()).reduce(f64::max)
}

/// The account a new design starts on: the one last used for design in this
/// repo, else the one with the most usage left, among those that can design.
fn suggest(rows: &[Value], last: Option<&str>) -> Option<String> {
    let can = |r: &&Value| r["available"] != json!(false);
    if let Some(last) = last {
        if rows.iter().filter(can).any(|r| r["account"] == last) {
            return Some(last.to_string());
        }
    }
    rows.iter()
        .filter(can)
        .min_by(|a, b| {
            let (x, y) = (a["used"].as_f64().unwrap_or(0.5), b["used"].as_f64().unwrap_or(0.5));
            x.partial_cmp(&y).unwrap_or(std::cmp::Ordering::Equal)
        })
        .and_then(|r| r["account"].as_str().map(str::to_string))
}

/// `design.accounts { sessionId? | cwd? }`: every Claude account with whether
/// it can design and how much of its plan is left, and the one to suggest.
fn accounts(app: &Arc<App>, msg: &Value) -> Value {
    let meta = msg["sessionId"].as_str().and_then(|s| app.meta(s));
    let cwd = meta.as_ref().map(|m| m.cwd.clone()).or_else(|| msg["cwd"].as_str().map(str::to_string)).unwrap_or_default();
    let last = remembered(&repo_key(meta.as_ref(), &cwd));
    let rows: Vec<Value> = crate::claude::claude_accounts(&app.accounts)
        .into_iter()
        .map(|account| {
            json!({
                "account": account,
                "name": account_name(app, &account),
                "available": available(app, &account),
                "used": used(app, &account),
            })
        })
        .collect();
    // An account never read yet gets read now; the next ask has the answer.
    for r in &rows {
        if r["available"].is_null() {
            if let Some(a) = r["account"].as_str() {
                crate::claude::refresh_models_soon(app, a);
            }
        }
    }
    let suggested = suggest(&rows, last.as_deref());
    json!({ "op": "design.accounts", "accounts": rows, "last": last, "suggested": suggested })
}

pub async fn handle(app: &Arc<App>, direct: &mpsc::UnboundedSender<String>, msg: &Value) -> Result<()> {
    let reply = |mut v: Value| {
        v["ref"] = msg["ref"].clone();
        let _ = direct.send(v.to_string());
    };
    match msg["op"].as_str().unwrap_or("") {
        "design.start" => {
            start(app, Some(direct), msg).await?;
        }
        "design.accounts" => reply(accounts(app, msg)),
        "design.frame" => {
            let sid = msg["sessionId"].as_str().context("missing `sessionId`")?;
            let round = msg["round"].as_u64().context("missing `round`")?;
            let name = msg["name"].as_str().context("missing `name`")?;
            if !app.meta(sid).is_some_and(|m| is_design(&m)) {
                bail!("not a design session");
            }
            let html = frame(sid, round, name)?;
            reply(json!({ "op": "design.frame", "sessionId": sid, "round": round, "name": name, "html": html }));
        }
        other => bail!("unknown op {other}"),
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_claude_artifact_links_are_kept() {
        assert!(is_artifact_url("https://claude.ai/artifact/9J5xrVtFhhJTZw5tqUyH8z"));
        assert!(!is_artifact_url("https://claude.ai/artifact/"));
        assert!(!is_artifact_url("https://claude.ai/artifact/abc?x=1"));
        assert!(!is_artifact_url("https://evil.example/artifact/abc"));
        assert!(!is_artifact_url("javascript:alert(1)"));
    }

    #[test]
    fn frame_names_stay_in_their_folder() {
        assert!(frame_name_ok("B-iphone.html"));
        assert!(frame_name_ok("A desktop.html"));
        assert!(!frame_name_ok("../x.html"));
        assert!(!frame_name_ok("a/b.html"));
        assert!(!frame_name_ok(".hidden.html"));
        assert!(!frame_name_ok("notes.md"));
    }

    #[test]
    fn the_brief_lists_what_the_parent_asked_for() {
        let msg = json!({ "brief": " Redesign billing ", "screens": ["plans", " "], "sizes": ["desktop", "iphone"], "directions": 3, "files": ["web/billing.tsx"] });
        assert_eq!(
            first_message(None, &msg),
            "Redesign billing\n\nScreens: plans\nSizes: desktop, iphone\nDirections: 3, as A, B, C…\nRead first: web/billing.tsx"
        );
        assert_eq!(expected_frames(&msg), Some(6));
        assert_eq!(expected_frames(&json!({ "brief": "x" })), None);
    }

    #[test]
    fn the_suggestion_is_the_repo_choice_then_the_most_left() {
        let rows = vec![
            json!({ "account": "default", "available": true, "used": 0.8 }),
            json!({ "account": "w", "available": true, "used": 0.2 }),
            json!({ "account": "x", "available": false, "used": 0.0 }),
        ];
        assert_eq!(suggest(&rows, None).as_deref(), Some("w"));
        assert_eq!(suggest(&rows, Some("default")).as_deref(), Some("default"));
        // A remembered account that can no longer design is passed over.
        assert_eq!(suggest(&rows, Some("x")).as_deref(), Some("w"));
    }
}
