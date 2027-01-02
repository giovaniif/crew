use std::process::Stdio;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use anyhow::{bail, Context, Result};
use base64::Engine as _;
use serde_json::{json, Value};
use tokio::process::Command;

use crate::app::App;
use crate::engines::application::login::report;
use crate::engines::domain::opencode::{default_inputs, device_code, go_windows, parse_api_models, parse_models, v2_permission_config, ways_in};
use crate::engines::infra::opencode::{http_within, secret, Login, Step};
use crate::shared::account::DEFAULT;

fn command(app: &App, account: &str) -> Result<Command> {
    let mut cmd = Command::new("opencode");
    if let Some(dir) = app.accounts.config_dir("opencode", account)? {
        cmd.env(crate::engines::domain::accounts::env_var("opencode"), dir);
    }
    cmd.stdin(Stdio::null()).kill_on_drop(true);
    Ok(cmd)
}

async fn run(app: &App, account: &str, args: &[&str]) -> std::io::Result<std::process::Output> {
    let mut cmd = command(app, account).map_err(|e| std::io::Error::other(e.to_string()))?;
    cmd.args(args).stdout(Stdio::piped()).stderr(Stdio::null());
    match tokio::time::timeout(Duration::from_secs(60), cmd.output()).await {
        Ok(out) => out,
        Err(_) => Err(std::io::Error::new(std::io::ErrorKind::TimedOut, format!("`opencode {}` did not answer", args.join(" ")))),
    }
}

pub async fn configure_agent(app: &App, account: &str, cmd: &mut Command) -> Result<()> {
    let out = run(app, account, &["--version"]).await.context("could not check the OpenCode version")?;
    if !out.status.success() {
        bail!("`opencode --version` failed");
    }
    let version = String::from_utf8_lossy(&out.stdout);
    let major = version.split_whitespace().last().and_then(|v| v.trim_start_matches('v').split('.').next()).and_then(|v| v.parse::<u32>().ok());
    if major.is_some_and(|v| v >= 2) {
        let content = std::env::var_os("OPENCODE_CONFIG_CONTENT").unwrap_or_default();
        let content = content.to_str().context("OpenCode's inline config is not UTF-8")?;
        cmd.env("OPENCODE_CONFIG_CONTENT", v2_permission_config(content)?);
    } else {
        cmd.env("OPENCODE_PERMISSION", r#"{"edit":"ask","bash":"ask","webfetch":"ask"}"#);
    }
    Ok(())
}

fn serve_command(app: &App, account: &str, port: u16, password: &str) -> Result<Command> {
    let mut cmd = Command::new("sh");
    cmd.args(["-c", r#""$@" & pid=$!; read _; kill $pid 2>/dev/null; wait $pid"#, "sh", "opencode", "serve", "--hostname", "127.0.0.1", "--port"])
        .arg(port.to_string())
        .env("OPENCODE_SERVER_USERNAME", "opencode")
        .env("OPENCODE_SERVER_PASSWORD", password)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    if let Some(dir) = app.accounts.config_dir("opencode", account)? {
        cmd.env(crate::engines::domain::accounts::env_var("opencode"), dir);
    }
    crate::engines::infra::rtk::record(&mut cmd, "opencode", account);
    Ok(cmd)
}

pub async fn load_models(app: &Arc<App>) -> Result<()> {
    let models = match run(app, DEFAULT, &["models", "--verbose"]).await {
        Ok(out) if out.status.success() => parse_models(&String::from_utf8_lossy(&out.stdout)),
        _ => match load_api_models(app).await {
            Ok(models) => models,
            Err(_) => {
                let out = run(app, DEFAULT, &["models"]).await?;
                if !out.status.success() {
                    bail!("`opencode models` failed");
                }
                parse_models(&String::from_utf8_lossy(&out.stdout))
            }
        },
    };
    let all = {
        let mut current = app.models.lock().unwrap();
        current["opencode"] = json!(models);
        current.clone()
    };
    app.broadcast(json!({ "op": "models", "models": all }));
    Ok(())
}

async fn load_api_models(app: &Arc<App>) -> Result<Vec<Value>> {
    let port = std::net::TcpListener::bind("127.0.0.1:0")?.local_addr()?.port();
    let password = secret()?;
    crate::engines::infra::rtk::ready("opencode", None).await;
    let mut child = serve_command(app, DEFAULT, port, &password)?.spawn().context("could not start `opencode serve`")?;
    let stdin = child.stdin.take().context("serve stdin")?;
    let auth = base64::engine::general_purpose::STANDARD.encode(format!("opencode:{password}"));
    let deadline = std::time::Instant::now() + Duration::from_secs(60);
    let initial = loop {
        if let Ok(answer) = http_within(Duration::from_secs(5), port, &auth, "GET", "/api/model", None).await {
            let models = parse_api_models(&answer);
            if !models.is_empty() {
                break models;
            }
        }
        if child.try_wait().ok().flatten().is_some() {
            bail!("`opencode serve` exited while loading models");
        }
        if std::time::Instant::now() >= deadline {
            bail!("OpenCode's server did not provide its models");
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    };
    let deadline = std::time::Instant::now() + Duration::from_secs(5);
    while let Some(remaining) = deadline.checked_duration_since(std::time::Instant::now()) {
        let Ok(plugins) = http_within(remaining, port, &auth, "GET", "/api/plugin", None).await else { break };
        if !plugins["data"].as_array().is_some_and(|plugins| plugins.is_empty()) {
            break;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    let models = http_within(Duration::from_secs(5), port, &auth, "GET", "/api/model", None)
        .await
        .ok()
        .map(|answer| parse_api_models(&answer))
        .filter(|models| !models.is_empty())
        .unwrap_or(initial);
    drop(stdin);
    Ok(models)
}

enum LimitsProbe {
    Windows(Value),
    NoGo,
    NotInstalled,
    Failed,
}

async fn go_key(app: &App, account: &str) -> Result<Option<String>> {
    let account_dir = app.accounts.config_dir("opencode", account)?;
    let out = match run(app, account, &["auth", "export", "opencode-go", "--standalone"]).await {
        Ok(out) => out,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.into()),
    };
    if out.status.success() {
        let entries: Vec<Value> = serde_json::from_slice(&out.stdout).context("OpenCode did not return Go credentials")?;
        return Ok(entries
            .iter()
            .find(|entry| entry["integrationID"] == "opencode-go" && entry["active"] == true && entry["value"]["type"] == "key")
            .and_then(|entry| entry["value"]["key"].as_str())
            .filter(|key| !key.is_empty())
            .map(str::to_owned));
    }
    let data = account_dir
        .or_else(|| std::env::var_os("XDG_DATA_HOME").filter(|p| !p.is_empty()).map(Into::into))
        .or_else(|| std::env::var_os("HOME").map(|home| std::path::PathBuf::from(home).join(".local/share")));
    let Some(path) = data.map(|dir| dir.join("opencode/auth.json")) else { return Ok(None) };
    let bytes = match tokio::fs::read(path).await {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e).context("Could not read OpenCode's Go login"),
    };
    let auth: Value = serde_json::from_slice(&bytes).map_err(|_| anyhow::anyhow!("OpenCode's logins could not be read"))?;
    let entry = &auth["opencode-go"];
    Ok(entry["key"].as_str().filter(|key| entry["type"] == "api" && !key.is_empty()).map(str::to_owned))
}

async fn has_console_login(app: &App, account: &str) -> bool {
    let Ok(out) = run(app, account, &["auth", "export", "opencode", "--standalone"]).await else { return false };
    if !out.status.success() {
        return false;
    }
    serde_json::from_slice::<Vec<Value>>(&out.stdout)
        .ok()
        .is_some_and(|entries| entries.iter().any(|entry| entry["integrationID"] == "opencode" && entry["active"] == true))
}

async fn probe_limits(app: &App, account: &str) -> LimitsProbe {
    match tokio::time::timeout(Duration::from_secs(12), run(app, account, &["api", "get", "/api/experimental/usage/limits", "--standalone"])).await {
        Ok(Ok(out)) if out.status.success() => match serde_json::from_slice::<Value>(&out.stdout) {
            Ok(answer) => match go_windows(&answer) {
                Some(usage) => LimitsProbe::Windows(usage),
                None => LimitsProbe::NoGo,
            },
            Err(_) => LimitsProbe::Failed,
        },
        Ok(Err(e)) if e.kind() == std::io::ErrorKind::NotFound => LimitsProbe::NotInstalled,
        _ => LimitsProbe::Failed,
    }
}

pub async fn refresh_usage(app: &Arc<App>, account: &str) -> Result<()> {
    app.accounts.check("opencode", account)?;
    let usage = match probe_limits(app, account).await {
        LimitsProbe::Windows(usage) => usage,
        LimitsProbe::NotInstalled => {
            app.clear_usage("opencode", account);
            bail!("Connect OpenCode Go to see its subscription limits");
        }
        LimitsProbe::NoGo => match read_go_key_usage(app, account).await? {
            Some(usage) => usage,
            None => {
                app.clear_usage("opencode", account);
                bail!("Connect OpenCode Go to see its subscription limits");
            }
        },
        LimitsProbe::Failed => match read_go_key_usage(app, account).await? {
            Some(usage) => usage,
            None => {
                if has_console_login(app, account).await {
                    bail!("Could not reach OpenCode Go");
                }
                app.clear_usage("opencode", account);
                bail!("Connect OpenCode Go to see its subscription limits");
            }
        },
    };
    app.set_usage("opencode", account, usage);
    Ok(())
}

async fn read_go_key_usage(app: &App, account: &str) -> Result<Option<Value>> {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    let Some(key) = go_key(app, account).await? else {
        return Ok(None);
    };
    let client = CLIENT.get_or_init(|| {
        reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_secs(10)).build().expect("an HTTP client")
    });
    let response = client.get("https://opencode.ai/inference/go/v1/usage").bearer_auth(key).send().await.context("Could not reach OpenCode Go")?;
    if matches!(response.status().as_u16(), 401 | 403) {
        return Ok(None);
    }
    if !response.status().is_success() {
        bail!("OpenCode Go returned HTTP {}", response.status());
    }
    let body = response.bytes().await.context("Could not read OpenCode Go usage")?;
    let answer = serde_json::from_slice(&body).map_err(|_| anyhow::anyhow!("OpenCode Go returned an unreadable usage report"))?;
    Ok(go_windows(&answer))
}

pub async fn run_usage_refresh(app: Arc<App>) {
    let Some(every) = crate::engines::infra::claude::usage_every() else { return };
    loop {
        let mut accounts = vec![DEFAULT.to_string()];
        accounts.extend(app.accounts.all().into_iter().filter(|a| a.engine == "opencode").map(|a| a.id));
        for account in accounts {
            let _ = refresh_usage(&app, &account).await;
        }
        tokio::time::sleep(every).await;
    }
}

pub async fn status(app: &Arc<App>, account: &str) -> Value {
    match run(app, account, &["models"]).await {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            app.clear_usage("opencode", account);
            json!({ "installed": false, "loggedIn": false })
        }
        Err(e) => json!({ "installed": true, "loggedIn": null, "error": e.to_string() }),
        Ok(out) if !out.status.success() => json!({ "installed": true, "loggedIn": null, "error": "`opencode models` failed" }),
        Ok(out) => {
            let mut providers: Vec<String> = Vec::new();
            for line in String::from_utf8_lossy(&out.stdout).lines() {
                if let Some((p, _)) = line.trim().split_once('/') {
                    if !providers.iter().any(|x| x == p) {
                        providers.push(p.to_string());
                    }
                }
            }
            if account == DEFAULT && !providers.is_empty() && !app.has_models("opencode") {
                let _ = load_models(app).await;
            }
            json!({ "installed": true, "loggedIn": !providers.is_empty(), "providers": providers })
        }
    }
}

async fn http(port: u16, auth: &str, method: &str, path: &str, body: Option<&Value>) -> Result<Value> {
    http_within(Duration::from_secs(60), port, auth, method, path, body).await
}

pub async fn start(app: &Arc<App>, account: &str) -> Result<()> {
    cancel(app, account);
    report(app, "opencode", account, "starting", json!({}));
    let port = std::net::TcpListener::bind("127.0.0.1:0")?.local_addr()?.port();
    let password = secret()?;
    crate::engines::infra::rtk::ready("opencode", None).await;
    let mut child = serve_command(app, account, port, &password)?.spawn().context("could not start `opencode serve`")?;
    let stdin = child.stdin.take().context("serve stdin")?;
    let auth = base64::engine::general_purpose::STANDARD.encode(format!("opencode:{password}"));
    let mut methods = None;
    let started = std::time::Instant::now();
    while started.elapsed() < Duration::from_secs(60) {
        if let Ok(m) = http_within(Duration::from_secs(5), port, &auth, "GET", "/provider/auth", None).await {
            methods = Some(m);
            break;
        }
        if child.try_wait().ok().flatten().is_some() {
            bail!("`opencode serve` exited: is OpenCode installed here?");
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    let methods = methods.context("OpenCode's server did not start")?;
    let providers = http(port, &auth, "GET", "/provider", None).await?;
    let list = ways_in(&providers, &methods);
    app.logins
        .opencode
        .lock()
        .unwrap()
        .insert(account.to_string(), Login { port, auth, _child: child, _stdin: stdin, methods, step: Step::Choosing, waiter: None });
    report(app, "opencode", account, "providers", json!({ "providers": list }));
    Ok(())
}

pub async fn choose(app: &Arc<App>, account: &str, provider: &str, index: u64) -> Result<()> {
    let (port, auth, method) = {
        let logins = app.logins.opencode.lock().unwrap();
        let l = logins.get(account).context("no OpenCode login is running; start again")?;
        let method = match l.methods[provider].as_array() {
            Some(list) => list.get(index as usize).cloned().context("no such way in")?,
            None => json!({ "type": "api", "label": "API key" }),
        };
        (l.port, l.auth.clone(), method)
    };
    if method["type"] == "api" {
        set_step(app, account, Step::Key { provider: provider.to_string() });
        report(app, "opencode", account, "key", json!({ "provider": provider, "label": method["label"] }));
        return Ok(());
    }
    let inputs = default_inputs(&method).context("this sign-in needs settings only the terminal asks for")?;
    let path = format!("/provider/{provider}/oauth/authorize");
    let res = http(port, &auth, "POST", &path, Some(&json!({ "method": index, "inputs": inputs }))).await?;
    let url = res["url"].as_str().unwrap_or("").to_string();
    if !url.starts_with("https://") && !url.starts_with("http://") {
        bail!("OpenCode gave no sign-in link");
    }
    let instructions = res["instructions"].as_str().unwrap_or("").to_string();
    if res["method"] == "code" {
        set_step(app, account, Step::Code { provider: provider.to_string(), method: index });
        report(app, "opencode", account, "url", json!({ "url": url, "instructions": instructions, "provider": provider }));
        return Ok(());
    }
    set_step(app, account, Step::Waiting);
    report(app, "opencode", account, "code", json!({ "url": url, "code": device_code(&instructions), "instructions": instructions, "provider": provider }));
    let (app2, account2, provider2) = (app.clone(), account.to_string(), provider.to_string());
    let waiter = tokio::spawn(async move {
        let path = format!("/provider/{provider2}/oauth/callback");
        let res = http_within(Duration::from_secs(15 * 60), port, &auth, "POST", &path, Some(&json!({ "method": index }))).await;
        finish(&app2, &account2, res.map(|_| ()));
    });
    if let Some(l) = app.logins.opencode.lock().unwrap().get_mut(account) {
        l.waiter = Some(waiter);
    }
    Ok(())
}

fn set_step(app: &App, account: &str, step: Step) {
    if let Some(l) = app.logins.opencode.lock().unwrap().get_mut(account) {
        l.step = step;
    }
}

pub async fn code(app: &Arc<App>, account: &str, code: &str) -> Result<()> {
    let (port, auth, step) = {
        let logins = app.logins.opencode.lock().unwrap();
        let l = logins.get(account).context("no OpenCode login is running; start again")?;
        let step = match &l.step {
            Step::Key { provider } => (provider.clone(), None),
            Step::Code { provider, method } => (provider.clone(), Some(*method)),
            _ => bail!("pick a provider first"),
        };
        (l.port, l.auth.clone(), step)
    };
    report(app, "opencode", account, "checking", json!({}));
    let (provider, method) = step;
    let res = match method {
        None => http(port, &auth, "PUT", &format!("/auth/{provider}"), Some(&json!({ "type": "api", "key": code }))).await,
        Some(m) => http(port, &auth, "POST", &format!("/provider/{provider}/oauth/callback"), Some(&json!({ "method": m, "code": code }))).await,
    };
    finish(app, account, res.map(|_| ()));
    Ok(())
}

fn finish(app: &Arc<App>, account: &str, res: Result<()>) {
    if app.logins.opencode.lock().unwrap().remove(account).is_none() {
        return;
    }
    match res {
        Ok(()) => {
            report(app, "opencode", account, "done", json!({}));
            crate::engines::application::acp::restart_when_idle(app, "opencode", account);
            let (app, account) = (app.clone(), account.to_string());
            tokio::spawn(async move {
                if account == DEFAULT {
                    let _ = load_models(&app).await;
                }
                crate::engines::application::login::broadcast_status(&app).await;
                if crate::engines::infra::claude::usage_every().is_some() {
                    let _ = refresh_usage(&app, &account).await;
                }
            });
        }
        Err(e) => report(app, "opencode", account, "failed", json!({ "error": format!("{e:#}") })),
    }
}

pub fn cancel(app: &App, account: &str) {
    app.logins.opencode.lock().unwrap().remove(account);
}
