use std::{
    collections::HashSet,
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};

use serde_json::{json, Value};
use sysinfo::{ProcessRefreshKind, System, UpdateKind};
use tokio::process::Command;

use crate::{git::worktree_root, state::App};

const DEFAULT_EVERY: Duration = Duration::from_secs(10 * 60);
const GH_TIMEOUT: Duration = Duration::from_secs(30);

pub async fn run(app: Arc<App>) {
    let every = match std::env::var("YARD_WORKTREE_SWEEP_SECS").ok().and_then(|s| s.parse::<u64>().ok()) {
        Some(0) => return,
        Some(s) => Duration::from_secs(s),
        None => DEFAULT_EVERY,
    };
    let mut tick = tokio::time::interval_at(tokio::time::Instant::now() + every.min(Duration::from_secs(60)), every);
    tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        tick.tick().await;
        sweep(&app).await;
    }
}

async fn sweep(app: &Arc<App>) {
    let root = canon(&worktree_root());
    let candidates = worktrees(&root);
    if candidates.is_empty() {
        return;
    }
    let busy = busy_folders(app);
    for wt in candidates {
        if busy.iter().any(|b| b.starts_with(&wt)) {
            continue;
        }
        let Some(path) = wt.to_str() else { continue };
        let why = if archived_only(app, path) && spent(path).await {
            Why::Spent
        } else if let Some(pr) = merged_pr(path).await {
            Why::Merged(pr)
        } else {
            continue;
        };
        if busy_folders(app).iter().any(|b| b.starts_with(&wt)) {
            continue;
        }
        remove(app, path, why).await;
    }
}

fn worktrees(root: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let Ok(repos) = std::fs::read_dir(root) else { return out };
    for repo in repos.flatten() {
        let Ok(entries) = std::fs::read_dir(repo.path()) else { continue };
        for wt in entries.flatten() {
            let path = canon(&wt.path());
            if path.starts_with(root) && path != root && path.join(".git").is_file() {
                out.push(path);
            }
        }
    }
    out
}

fn busy_folders(app: &App) -> Vec<PathBuf> {
    let (mut busy, resting): (Vec<PathBuf>, Vec<String>) = {
        let map = app.sessions.lock().unwrap();
        let busy = map
            .values()
            .filter(|s| !at_rest(&s.meta.status))
            .map(|s| canon(Path::new(&s.meta.cwd)))
            .collect();
        (busy, map.values().filter(|s| at_rest(&s.meta.status)).map(|s| s.meta.id.clone()).collect())
    };
    let idle_engines: HashSet<u64> = resting
        .iter()
        .flat_map(|sid| app.guard.procs(sid))
        .filter(|p| p["engine"] == true)
        .filter_map(|p| p["pid"].as_u64())
        .collect();
    let mut sys = System::new();
    sys.refresh_processes_specifics(ProcessRefreshKind::new().with_cwd(UpdateKind::Always));
    busy.extend(
        sys.processes()
            .iter()
            .filter(|(pid, _)| !idle_engines.contains(&(pid.as_u32() as u64)))
            .filter_map(|(_, p)| p.cwd())
            .map(canon),
    );
    busy
}

fn at_rest(status: &str) -> bool {
    !matches!(status, "running" | "needs_approval" | "queued")
}

enum Why {
    Merged(u64),
    Spent,
}

fn archived_only(app: &App, wt: &str) -> bool {
    let root = Path::new(wt);
    let map = app.sessions.lock().unwrap();
    let mut here = map.values().filter(|s| canon(Path::new(&s.meta.cwd)).starts_with(root)).peekable();
    here.peek().is_some() && here.all(|s| s.meta.archived)
}

async fn spent(wt: &str) -> bool {
    let Some((true, status)) = git(wt, &["status", "--porcelain"]).await else { return false };
    if !status.trim().is_empty() {
        return false;
    }
    let own = match git(wt, &["symbolic-ref", "-q", "HEAD"]).await {
        Some((true, r)) => r.trim().to_string(),
        _ => String::new(),
    };
    let Some((true, refs)) =
        git(wt, &["for-each-ref", "--contains", "HEAD", "--format=%(refname)", "refs/heads", "refs/remotes"]).await
    else {
        return false;
    };
    refs.lines().map(str::trim).any(|r| !r.is_empty() && r != own && !r.ends_with("/HEAD"))
}

async fn merged_pr(wt: &str) -> Option<u64> {
    let (ok, status) = git(wt, &["status", "--porcelain"]).await?;
    if !ok || !status.trim().is_empty() {
        return None;
    }
    let (ok, head) = git(wt, &["rev-parse", "HEAD"]).await?;
    let head = head.trim();
    if !ok || head.len() < 40 {
        return None;
    }
    let child = Command::new("gh")
        .args(["pr", "list", "--state", "merged", "--search", head, "--json", "number,headRefOid", "--limit", "10"])
        .current_dir(wt)
        .env("GH_PROMPT_DISABLED", "1")
        .env("GH_NO_UPDATE_NOTIFIER", "1")
        .kill_on_drop(true)
        .output();
    let out = tokio::time::timeout(GH_TIMEOUT, child).await.ok()?.ok()?;
    if !out.status.success() {
        return None;
    }
    pick_merged(&serde_json::from_slice(&out.stdout).ok()?, head)
}

fn pick_merged(list: &Value, head: &str) -> Option<u64> {
    list.as_array()?.iter().find(|pr| pr["headRefOid"] == head).and_then(|pr| pr["number"].as_u64())
}

async fn remove(app: &Arc<App>, wt: &str, why: Why) {
    let Some((true, list)) = git(wt, &["worktree", "list", "--porcelain"]).await else { return };
    let Some(main) = list.lines().next().and_then(|l| l.strip_prefix("worktree ")).map(str::to_string) else { return };
    let branch = git(wt, &["branch", "--show-current"]).await.map(|(_, b)| b.trim().to_string()).unwrap_or_default();
    let sids = sessions_in(app, wt);
    for sid in &sids {
        crate::claude::kill(app, sid);
    }
    if let Err(e) = git_err(&main, &["worktree", "remove", "--", wt]).await {
        eprintln!("yardd: kept worktree {wt}: {e}");
        return;
    }
    let reason = match why {
        Why::Merged(pr) => format!("pull request #{pr} was merged"),
        Why::Spent => "its sessions are archived and its commits are on another branch".to_string(),
    };
    let mut text = format!("Worktree removed: {reason}.");
    if !branch.is_empty() {
        match git_err(&main, &["branch", "-D", "--", &branch]).await {
            Ok(()) => text = format!("Worktree and branch {branch} removed: {reason}."),
            Err(e) => eprintln!("yardd: removed worktree {wt}, kept branch {branch}: {e}"),
        }
    }
    eprintln!("yardd: {text} ({wt})");
    for sid in &sids {
        app.emit(sid, json!({ "type": "note", "text": text }));
    }
}

fn sessions_in(app: &App, wt: &str) -> Vec<String> {
    let root = Path::new(wt);
    app.sessions
        .lock()
        .unwrap()
        .values()
        .filter(|s| canon(Path::new(&s.meta.cwd)).starts_with(root))
        .map(|s| s.meta.id.clone())
        .collect()
}

fn canon(p: &Path) -> PathBuf {
    std::fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf())
}

async fn git(cwd: &str, args: &[&str]) -> Option<(bool, String)> {
    let out = Command::new("git").arg("-C").arg(cwd).args(args).output().await.ok()?;
    Some((out.status.success(), String::from_utf8_lossy(&out.stdout).into_owned()))
}

async fn git_err(cwd: &str, args: &[&str]) -> Result<(), String> {
    let out = Command::new("git").arg("-C").arg(cwd).args(args).output().await.map_err(|e| e.to_string())?;
    if out.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEAD: &str = "0123456789abcdef0123456789abcdef01234567";

    #[test]
    fn only_the_pr_whose_head_is_the_worktree_counts() {
        let list = json!([
            { "number": 7, "headRefOid": "ffffffffffffffffffffffffffffffffffffffff" },
            { "number": 9, "headRefOid": HEAD },
        ]);
        assert_eq!(pick_merged(&list, HEAD), Some(9));
        assert_eq!(pick_merged(&json!([{ "number": 7, "headRefOid": "ffff" }]), HEAD), None);
        assert_eq!(pick_merged(&json!([]), HEAD), None);
        assert_eq!(pick_merged(&json!({ "error": "x" }), HEAD), None);
    }
}
