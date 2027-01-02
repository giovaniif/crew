use std::{path::PathBuf, process::Command, sync::Mutex, time::Duration};

use base64::Engine;
use serde_json::{json, Value};
use tauri::{
    webview::{NewWindowResponse, PageLoadEvent, WebviewBuilder},
    AppHandle, Listener, LogicalPosition, LogicalSize, Manager, Url, Webview, WebviewUrl,
};
use tauri_plugin_dialog::DialogExt;

use crate::cookies;

const ASK: &str = "crew:browser";
const VIEW: &str = "browser";
const INSPECTOR: &str = include_str!("../../../daemon/src/previews/infra/inspect.js");
const GRAB_FOR: Duration = Duration::from_secs(120);
const GRAB_EVERY: Duration = Duration::from_millis(200);

static AREA: Mutex<Option<(f64, f64, f64, f64)>> = Mutex::new(None);

fn crews_page(app: &AppHandle) -> Option<Webview> {
    let page = app.get_webview("main")?;
    let url = page.url().ok()?;
    #[cfg(windows)]
    let server = crate::this_pc::server(app);
    #[cfg(not(windows))]
    let server = None::<Url>;
    crate::microphone::may_listen(&url, crate::port(), server.as_ref()).then_some(page)
}

fn tell(app: &AppHandle, detail: Value) {
    let Some(page) = crews_page(app) else { return };
    let script = format!("window.dispatchEvent(new CustomEvent('{ASK}', {{ detail: {detail} }}))");
    if let Err(e) = page.eval(script) {
        eprintln!("crew: could not reach the page: {e}");
    }
}

fn failed(app: &AppHandle, why: impl std::fmt::Display) {
    tell(app, json!({ "type": "error", "message": why.to_string() }));
}

fn web(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https")
}

fn address(ask: &Value) -> Option<Url> {
    ask["url"].as_str().and_then(|u| Url::parse(u).ok()).filter(web)
}

fn at(view: &Webview) {
    if let Ok(url) = view.url() {
        tell(view.app_handle(), json!({ "type": "at", "url": url.as_str() }));
    }
}

fn profile(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_local_data_dir().ok().map(|dir| dir.join("browser"))
}

fn create(app: &AppHandle, url: Url, place: (f64, f64, f64, f64)) -> Result<(), String> {
    let window = app.get_window("main").ok_or("Crew's window is gone")?;
    let mut builder = WebviewBuilder::new(VIEW, WebviewUrl::External(url))
        .on_navigation(|url| matches!(url.scheme(), "http" | "https" | "about" | "data" | "blob"))
        .on_new_window(|url, _| {
            open_here(url);
            NewWindowResponse::Deny
        })
        .on_page_load(|view, payload| {
            if payload.event() == PageLoadEvent::Finished {
                at(&view);
            }
        })
        .on_document_title_changed(|view, _| at(&view));
    if let Some(dir) = profile(app) {
        builder = builder.data_directory(dir);
    }
    let (x, y, w, h) = place;
    window.add_child(builder, LogicalPosition::new(x, y), LogicalSize::new(w, h)).map(drop).map_err(|e| e.to_string())
}

static OPEN_HERE: Mutex<Option<AppHandle>> = Mutex::new(None);

fn open_here(url: Url) {
    let Some(app) = OPEN_HERE.lock().unwrap_or_else(|e| e.into_inner()).clone() else { return };
    if !web(&url) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        if let Some(view) = app.get_webview(VIEW) {
            let _ = view.navigate(url);
        }
    });
}

pub fn hide(app: &AppHandle) {
    if let Some(view) = app.get_webview(VIEW) {
        let _ = view.hide();
    }
}

fn show(app: &AppHandle, ask: &Value) -> Result<(), String> {
    let number = |name: &str| ask[name].as_f64().filter(|n| n.is_finite() && *n >= 0.0);
    let (Some(x), Some(y), Some(w), Some(h)) = (number("x"), number("y"), number("width"), number("height")) else {
        return Err("The page sent no place for the browser".into());
    };
    *AREA.lock().unwrap_or_else(|e| e.into_inner()) = Some((x, y, w, h));
    match app.get_webview(VIEW) {
        Some(view) => {
            view.set_position(LogicalPosition::new(x, y)).map_err(|e| e.to_string())?;
            view.set_size(LogicalSize::new(w, h)).map_err(|e| e.to_string())?;
            view.show().map_err(|e| e.to_string())
        }
        None => match address(ask) {
            Some(url) => create(app, url, (x, y, w, h)),
            None => Ok(()),
        },
    }
}

async fn grab(app: AppHandle) {
    let Some(view) = app.get_webview(VIEW) else { return };
    if let Err(e) = view.eval(INSPECTOR).and_then(|()| view.eval("window.__crewInspect?.grab()")) {
        return failed(&app, e);
    }
    let until = tokio::time::Instant::now() + GRAB_FOR;
    while tokio::time::Instant::now() < until {
        tokio::time::sleep(GRAB_EVERY).await;
        let (send, mut got) = tokio::sync::mpsc::unbounded_channel();
        let asked = view.eval_with_callback("window.__crewInspect ? window.__crewInspect.take() : { op: 'cancelled' }", move |answer| {
            let _ = send.send(answer);
        });
        if asked.is_err() {
            return;
        }
        let Ok(Some(answer)) = tokio::time::timeout(Duration::from_secs(2), got.recv()).await else { continue };
        let message: Value = serde_json::from_str(&answer).unwrap_or_default();
        match message["op"].as_str() {
            Some("grabbed") => return tell(&app, json!({ "type": "grabbed", "element": message["element"] })),
            Some("cancelled") => return tell(&app, json!({ "type": "cancelled" })),
            _ => {}
        }
    }
    tell(&app, json!({ "type": "cancelled" }));
}

#[cfg(windows)]
fn capture_command(x: f64, y: f64, w: f64, h: f64, scale: f64, file: &std::path::Path) -> Command {
    use std::os::windows::process::CommandExt;
    let px = |n: f64| (n * scale).round() as i64;
    let script = format!(
        "Add-Type -AssemblyName System.Drawing; \
         Add-Type -Name Dpi -Namespace Crew -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool SetProcessDPIAware();'; \
         [void][Crew.Dpi]::SetProcessDPIAware(); \
         $b = New-Object System.Drawing.Bitmap({width},{height}); \
         [System.Drawing.Graphics]::FromImage($b).CopyFromScreen({left},{top},0,0,$b.Size); \
         $b.Save('{path}')",
        width = px(w).max(1),
        height = px(h).max(1),
        left = px(x),
        top = px(y),
        path = file.display().to_string().replace('\'', "''"),
    );
    let mut command = Command::new("powershell.exe");
    command.args(["-NoProfile", "-NonInteractive", "-Command", &script]).creation_flags(0x0800_0000);
    command
}

#[cfg(not(windows))]
fn capture_command(x: f64, y: f64, w: f64, h: f64, _scale: f64, file: &std::path::Path) -> Command {
    let mut command = Command::new("/usr/sbin/screencapture");
    command.arg("-x").arg(format!("-R{x},{y},{w},{h}")).arg(file);
    command
}

fn capture(app: &AppHandle) -> Result<String, String> {
    let window = app.get_window("main").ok_or("Crew's window is gone")?;
    let (x, y, w, h) = AREA.lock().unwrap_or_else(|e| e.into_inner()).ok_or("The browser is not open")?;
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    let origin = window.inner_position().map_err(|e| e.to_string())?.to_logical::<f64>(scale);
    let file = std::env::temp_dir().join(format!("crew-browser-{}.png", std::process::id()));
    let status = capture_command(origin.x + x, origin.y + y, w, h, scale, &file).status().map_err(|e| e.to_string())?;
    let read = std::fs::read(&file);
    let _ = std::fs::remove_file(&file);
    match read {
        Ok(png) if status.success() => Ok(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png))),
        _ => Err("The screen could not be captured. On a Mac, allow Crew to record the screen in System Settings.".into()),
    }
}

fn import(app: &AppHandle) {
    let handle = app.clone();
    app.dialog().file().set_title("Import cookies").add_filter("Cookie file", &["txt", "json"]).pick_file(move |picked| {
        let Some(path) = picked.and_then(|p| p.into_path().ok()) else { return };
        tauri::async_runtime::spawn(async move {
            let Some(view) = handle.get_webview(VIEW) else { return failed(&handle, "Open a page first, then import.") };
            let text = match std::fs::read_to_string(&path) {
                Ok(text) => text,
                Err(e) => return failed(&handle, e),
            };
            let count = cookies::read(&text).into_iter().map(|c| view.set_cookie(c.cookie())).filter(Result::is_ok).count();
            let _ = view.reload();
            tell(&handle, json!({ "type": "imported", "count": count }));
        });
    });
}

async fn answer(app: AppHandle, ask: Value) {
    let view = app.get_webview(VIEW);
    let done: Result<(), String> = match (ask["op"].as_str().unwrap_or_default(), view) {
        ("show", _) => show(&app, &ask),
        ("hide", _) => {
            hide(&app);
            Ok(())
        }
        ("go", Some(view)) => match address(&ask) {
            Some(url) => view.navigate(url).map_err(|e| e.to_string()),
            None => Err("Only web addresses open here".into()),
        },
        ("back", Some(view)) => view.eval("history.back()").map_err(|e| e.to_string()),
        ("forward", Some(view)) => view.eval("history.forward()").map_err(|e| e.to_string()),
        ("reload", Some(view)) => view.reload().map_err(|e| e.to_string()),
        ("grab", Some(_)) => {
            grab(app.clone()).await;
            Ok(())
        }
        ("cancel", Some(view)) => view.eval("window.__crewInspect?.cancel(); window.__crewInspect = undefined").map_err(|e| e.to_string()),
        ("devtools", Some(view)) => {
            view.open_devtools();
            Ok(())
        }
        ("external", Some(view)) => view.url().map(|url| crate::open_outside(&url)).map_err(|e| e.to_string()),
        ("zoom", Some(view)) => view.set_zoom(ask["factor"].as_f64().unwrap_or(1.0).clamp(0.25, 4.0)).map_err(|e| e.to_string()),
        ("clear", Some(view)) => view.clear_all_browsing_data().and_then(|()| view.reload()).map_err(|e| e.to_string()),
        ("capture", _) => capture(&app).map(|data| tell(&app, json!({ "type": "shot", "dataUrl": data }))),
        ("import", _) => {
            import(&app);
            Ok(())
        }
        _ => Ok(()),
    };
    if let Err(e) = done {
        failed(&app, e);
    }
}

pub fn listen(app: &AppHandle) {
    *OPEN_HERE.lock().unwrap_or_else(|e| e.into_inner()) = Some(app.clone());
    let handle = app.clone();
    app.listen_any(ASK, move |event| {
        let Ok(ask) = serde_json::from_str::<Value>(event.payload()) else { return };
        if crews_page(&handle).is_none() {
            return;
        }
        tauri::async_runtime::spawn(answer(handle.clone(), ask));
    });
}
