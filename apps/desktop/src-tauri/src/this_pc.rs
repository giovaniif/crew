use std::{
    io::{BufRead, BufReader, Write},
    os::windows::process::CommandExt,
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};

use serde_json::{json, Value};
use tauri::{
    ipc::{CapabilityBuilder, Channel},
    AppHandle, Manager, Url, WebviewUrl, WebviewWindow,
};

use crate::place::{self, Place, Saved};

const NO_WINDOW: u32 = 0x0800_0000;
const NOT_INSTALLED: i32 = 3;
const STARTS_WITHIN: Duration = Duration::from_secs(20);
const RELEASES: &str = "https://github.com/giovaniif/crew/releases";
const INSTALL: &str = include_str!("../../../../scripts/remote-install.sh");
const START: &str = include_str!("../scripts/start-in-wsl.sh");
const OUR_PAGE: &str = "index.html";

#[derive(Default)]
pub struct Linux(Mutex<Option<Child>>);

fn file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("place.json"))
}

fn saved(app: &AppHandle) -> Saved {
    file(app).map(|f| place::load(&f)).unwrap_or_default()
}

pub fn server(app: &AppHandle) -> Option<Url> {
    match saved(app).place {
        Some(Place::Server(url)) => Some(url),
        _ => None,
    }
}

fn remember(app: &AppHandle, change: impl FnOnce(&mut Saved)) -> Result<(), String> {
    let file = file(app)?;
    let mut saved = place::load(&file);
    change(&mut saved);
    place::save(&file, &saved).map_err(|e| format!("Could not save the choice: {e}"))
}

pub fn first_page(app: &AppHandle) -> WebviewUrl {
    match saved(app).place {
        Some(Place::Server(url)) => {
            trust(app, &url);
            WebviewUrl::External(url)
        }
        _ => WebviewUrl::App(OUR_PAGE.into()),
    }
}

fn trust(app: &AppHandle, server: &Url) {
    let allowed = CapabilityBuilder::new(format!("server-{}", server.host_str().unwrap_or_default().replace(|c: char| !c.is_ascii_alphanumeric(), "-")))
        .local(false)
        .remote(server.origin().ascii_serialization())
        .window("main")
        .permission("notification:allow-is-permission-granted")
        .permission("notification:allow-request-permission")
        .permission("notification:allow-notify")
        .permission("notification:allow-register-listener")
        .permission("notification:allow-remove-listener")
        .permission("core:event:allow-emit");
    if let Err(e) = app.add_capability(allowed) {
        eprintln!("crew: {server} cannot show notifications: {e}");
    }
}

pub fn choose_again(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else { return };
    if let Err(e) = remember(app, |s| s.place = None) {
        eprintln!("crew: {e}");
    }
    let page = Url::parse("http://tauri.localhost/").expect("static url");
    if let Err(e) = window.navigate(page) {
        eprintln!("crew: could not show the choice: {e}");
    }
}

fn asked_by_our_page(window: &WebviewWindow) -> Result<(), String> {
    let ours = window.url().is_ok_and(|u| u.host_str() == Some("tauri.localhost"));
    ours.then_some(()).ok_or_else(|| "Only the app's own page can do this.".into())
}

#[tauri::command]
pub async fn current_place(window: WebviewWindow) -> Result<Value, String> {
    asked_by_our_page(&window)?;
    let app = window.app_handle().clone();
    let linux = tauri::async_runtime::spawn_blocking(distribution).await.map_err(|e| e.to_string())?;
    Ok(json!({ "thisPc": saved(&app).place == Some(Place::ThisPc), "linux": linux }))
}

#[tauri::command]
pub async fn use_server(window: WebviewWindow, address: String) -> Result<(), String> {
    asked_by_our_page(&window)?;
    let url = place::server(&address)?;
    let app = window.app_handle();
    remember(app, |s| s.place = Some(Place::Server(url.clone())))?;
    trust(app, &url);
    window.navigate(url).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn use_this_pc(window: WebviewWindow, progress: Channel<String>) -> Result<(), String> {
    asked_by_our_page(&window)?;
    let app = window.app_handle().clone();
    remember(&app, |s| s.place = Some(Place::ThisPc))?;
    let port = crate::port();
    tauri::async_runtime::spawn_blocking(move || run_here(&app, port, &progress)).await.map_err(|e| e.to_string())??;
    window.navigate(Url::parse(&format!("http://127.0.0.1:{port}/")).expect("static url")).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn install_linux(window: WebviewWindow) -> Result<(), String> {
    asked_by_our_page(&window)?;
    let started = Command::new("powershell.exe")
        .args(["-NoProfile", "-Command", "Start-Process wsl.exe -ArgumentList '--install' -Verb RunAs"])
        .creation_flags(NO_WINDOW)
        .status()
        .is_ok_and(|s| s.success());
    started.then_some(()).ok_or_else(|| "Windows did not start the installation. Run `wsl --install` in a terminal opened as administrator.".into())
}

fn wsl() -> Command {
    let mut cmd = Command::new("wsl.exe");
    cmd.env("WSL_UTF8", "1").creation_flags(NO_WINDOW);
    cmd
}

fn distribution() -> Option<String> {
    let out = wsl().args(["--list", "--quiet"]).stdin(Stdio::null()).output().ok()?;
    out.status.success().then(|| place::distribution(&String::from_utf8_lossy(&out.stdout))).flatten()
}

fn keep_awake(app: &AppHandle, linux: &str) -> Result<(), String> {
    let child = wsl()
        .args(["-d", linux, "--exec", "cat"])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Could not start {linux}: {e}"))?;
    *app.state::<Linux>().0.lock().unwrap_or_else(|e| e.into_inner()) = Some(child);
    Ok(())
}

fn run_script(linux: &str, script: &str, port: u16, progress: &Channel<String>) -> Result<i32, String> {
    let mut child = wsl()
        .args(["-d", linux, "--cd", "~", "--exec", "bash", "-s", "--", &port.to_string()])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Could not start {linux}: {e}"))?;
    let mut stdin = child.stdin.take().ok_or("no input to Linux")?;
    let script = script.replace('\r', "");
    let writing = thread::spawn(move || stdin.write_all(script.as_bytes()));
    let mut failure = None;
    if let Some(out) = child.stdout.take() {
        for line in BufReader::new(out).lines().map_while(Result::ok) {
            match line.strip_prefix("@@") {
                Some(mark) => failure = mark.strip_prefix("fail ").map(str::to_string).or(failure),
                None => drop(progress.send(line)),
            }
        }
    }
    let _ = writing.join();
    let code = child.wait().map_err(|e| e.to_string())?.code().unwrap_or(-1);
    match failure {
        Some(reason) => Err(format!("Crew could not be installed: {reason}.")),
        None => Ok(code),
    }
}

fn answers(port: u16, within: Duration) -> Option<String> {
    let deadline = Instant::now() + within;
    loop {
        if let Some(health) = crate::health(port) {
            return Some(health);
        }
        if Instant::now() >= deadline {
            return None;
        }
        thread::sleep(Duration::from_millis(250));
    }
}

fn rtk_choice() -> &'static str {
    match std::env::var("CREW_RTK").as_deref() {
        Ok("off") => "export CREW_RTK=off\n",
        Ok("on") => "export CREW_RTK=on\n",
        _ => "",
    }
}

fn install(app: &AppHandle, linux: &str, port: u16, progress: &Channel<String>) -> Result<(), String> {
    let version = app.package_info().version.to_string();
    let rtk = rtk_choice();
    let from = |place: &str| run_script(linux, &format!("export CREW_RELEASE_URL='{place}'\n{rtk}{INSTALL}"), port, progress);
    let done = match std::env::var("CREW_RELEASE_URL").ok().filter(|u| !u.is_empty() && !u.contains('\'')) {
        Some(chosen) => from(&chosen),
        None => from(&format!("{RELEASES}/download/v{version}")).or_else(|_| from(&format!("{RELEASES}/latest/download"))),
    }?;
    if done != 0 {
        return Err("Crew could not be installed in Linux.".into());
    }
    remember(app, |s| s.installed_by = Some(version))
}

fn run_here(app: &AppHandle, port: u16, progress: &Channel<String>) -> Result<(), String> {
    let _ = progress.send("Looking for Linux on this PC".into());
    let linux = distribution().ok_or("Linux (WSL) is not installed on this PC yet.")?;
    keep_awake(app, &linux)?;
    let _ = progress.send(format!("Starting Crew in {linux}"));
    let mut started = run_script(&linux, &format!("{}{START}", rtk_choice()), port, progress)?;
    let version = app.package_info().version.to_string();
    if started == 0 {
        let running = answers(port, STARTS_WITHIN);
        let old = running.as_deref().and_then(place::version_of).is_some_and(|v| place::is_older(v, &version));
        if running.is_some() && !(old && saved(app).installed_by.as_deref() != Some(&version)) {
            return Ok(());
        }
        started = NOT_INSTALLED;
    }
    if started != NOT_INSTALLED {
        return Err(format!("{linux} did not start. Open it once from the Start menu, then try again."));
    }
    install(app, &linux, port, progress)?;
    answers(port, STARTS_WITHIN).map(drop).ok_or_else(|| format!("Crew runs in {linux}, but Windows cannot reach it on port {port}."))
}
