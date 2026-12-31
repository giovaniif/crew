use std::process::Stdio;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{bail, ensure, Context, Result};
use serde_json::{json, Value};
use tokio::io::AsyncReadExt;
use tokio::process::Command;
use tokio::sync::oneshot;

use crate::app::App;
use crate::engines::application::login::{broadcast_status, last_line, report};
use crate::engines::domain::github::{account_in, author, device_prompt};
use crate::engines::infra::login::PendingGitHub;
use crate::shared::account::DEFAULT;
use crate::workspace::pr::{gh, git};

pub const NAME: &str = "github";

const HOST: &str = "github.com";

const CODE_LASTS: Duration = Duration::from_secs(16 * 60);

fn home() -> String {
    std::env::var("HOME").unwrap_or_else(|_| "/".into())
}

fn env_token() -> Option<&'static str> {
    ["GH_TOKEN", "GITHUB_TOKEN"].into_iter().find(|k| std::env::var(k).is_ok_and(|v| !v.is_empty()))
}

async fn check(app: &App) {
    let _one = app.logins.github_checking.lock().await;
    app.logins.github_wanted.store(false, Ordering::SeqCst);
    let now = status().await;
    let mut told = app.logins.told.lock().unwrap();
    let news = told.github.replace(now.clone()) != Some(now);
    if news && told.gathering == 0 {
        told.message().into_iter().for_each(|message| app.broadcast(message));
    }
}

pub fn check_soon(app: &Arc<App>) {
    if app.logins.github_wanted.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    tokio::spawn(async move {
        check(&app).await;
    });
}

async fn status() -> Value {
    match gh(&home(), &["auth", "status", "--active", "--hostname", HOST]).await {
        Err(e) if e.to_string().contains("not installed") => json!({ "installed": false, "loggedIn": false }),
        Err(e) => json!({ "installed": true, "loggedIn": null, "error": e.to_string() }),
        Ok(Ok(text)) => json!({ "installed": true, "loggedIn": true, "account": account_in(&text) }),
        Ok(Err(text)) if text.to_lowercase().contains("timeout") => json!({ "installed": true, "loggedIn": null, "error": "GitHub did not answer" }),
        Ok(Err(_)) => json!({ "installed": true, "loggedIn": false }),
    }
}

pub fn start(app: &Arc<App>) -> Result<()> {
    cancel(app);
    if let Some(name) = env_token() {
        bail!("{name} is set on this machine, so GitHub uses that token. Remove it to sign in here");
    }
    let mut child = Command::new("gh")
        .args(["auth", "login", "--hostname", HOST, "--git-protocol", "https", "--web", "--skip-ssh-key", "--scopes", "workflow"])
        .current_dir(home())
        .env("GH_NO_UPDATE_NOTIFIER", "1")
        .env("NO_COLOR", "1")
        .env("GH_BROWSER", "true")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .context("Could not start gh: is the GitHub CLI installed here?")?;
    let mut err = child.stderr.take().context("gh stderr")?;
    let id = app.logins.next.fetch_add(1, Ordering::Relaxed);
    let (stop, mut stopped) = oneshot::channel();
    *app.logins.github.lock().unwrap() = Some(PendingGitHub { id, _stop: stop });
    report(app, NAME, DEFAULT, "starting", json!({}));

    let app = app.clone();
    tokio::spawn(async move {
        let mut text = String::new();
        let run = async {
            let mut shown = false;
            let mut chunk = [0u8; 4096];
            while let Ok(n @ 1..) = err.read(&mut chunk).await {
                text.push_str(&String::from_utf8_lossy(&chunk[..n]));
                if !shown {
                    if let Some((url, code)) = device_prompt(&text) {
                        shown = true;
                        report(&app, NAME, DEFAULT, "code", json!({ "url": url, "code": code }));
                    }
                }
            }
            child.wait().await.is_ok_and(|s| s.success())
        };
        let ok = tokio::select! {
            ok = tokio::time::timeout(CODE_LASTS, run) => ok.unwrap_or(false),
            _ = &mut stopped => return,
        };
        if app.logins.github.lock().unwrap().take_if(|l| l.id == id).is_none() {
            return;
        }
        if ok {
            let warning = set_up_git().await.err().map(|e| format!("GitHub is connected, but git is not set up on this machine: {e:#}"));
            report(&app, NAME, DEFAULT, "done", json!({ "warning": warning }));
        } else {
            let error = last_line(&text).filter(|l| !l.contains("web browser")).unwrap_or_else(|| "The login did not finish.".into());
            report(&app, NAME, DEFAULT, "failed", json!({ "error": error }));
        }
        check(&app).await;
        broadcast_status(&app).await;
    });
    Ok(())
}

pub async fn sign_out(app: &App) -> Result<()> {
    if let Some(name) = env_token() {
        bail!("{name} is set on this machine, so GitHub uses that token. Remove it there to disconnect");
    }
    if cancel(app) {
        report(app, NAME, DEFAULT, "cancelled", json!({}));
    }
    let mut state = status().await;
    ensure!(state["loggedIn"] == true, "GitHub is not connected here");
    let mut gone: Vec<String> = Vec::new();
    while state["loggedIn"] == true {
        let account = state["account"].as_str().context("gh did not name its account")?.to_string();
        ensure!(!gone.contains(&account), "GitHub: {account} is still signed in");
        if let Err(e) = gh(&home(), &["auth", "logout", "--hostname", HOST, "--user", &account]).await? {
            bail!("GitHub: {}", last_line(&e).unwrap_or_else(|| "could not disconnect".into()));
        }
        gone.push(account);
        state = status().await;
    }
    ensure!(state["loggedIn"] == false, "GitHub: {}", state["error"].as_str().unwrap_or("could not check that it is disconnected"));
    check(app).await;
    Ok(())
}

pub fn cancel(app: &App) -> bool {
    app.logins.github.lock().unwrap().take().is_some()
}

async fn git_setting(home: &str, args: &[&str]) -> Result<bool> {
    let (found, value) = git(home, &[&["config"], args].concat()).await?;
    Ok(found && !value.trim().is_empty())
}

async fn save_git_setting(home: &str, key: &str, value: &str) -> Result<()> {
    let (saved, _) = git(home, &["config", "--global", key, value]).await?;
    ensure!(saved, "git could not save {key}");
    Ok(())
}

async fn set_up_git() -> Result<()> {
    let home = home();
    if !git_setting(&home, &["--get-urlmatch", "credential.helper", "https://github.com"]).await? {
        save_git_setting(&home, "credential.https://github.com.helper", "!gh auth git-credential").await?;
    }
    let has_name = git_setting(&home, &["user.name"]).await?;
    let has_email = git_setting(&home, &["user.email"]).await?;
    if has_name && has_email {
        return Ok(());
    }
    let user = gh(&home, &["api", "user"]).await?.map_err(|e| anyhow::anyhow!("gh api user: {}", e.trim()))?;
    let (name, email) = author(&serde_json::from_str(&user)?).context("GitHub named no user")?;
    if !has_name {
        save_git_setting(&home, "user.name", &name).await?;
    }
    if !has_email {
        save_git_setting(&home, "user.email", &email).await?;
    }
    Ok(())
}
