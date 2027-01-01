use std::path::PathBuf;

use serde_json::{json, Value};
use tauri::{AppHandle, Listener, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::pc_tools::{self, Tool};

const CALL: &str = "crew:pc-call";
const READY: &str = "crew:pc-ready";
const WINDOW: &str = "tools";

fn file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("tools.json"))
}

fn tools(app: &AppHandle) -> Vec<Tool> {
    file(app).map(|f| pc_tools::load(&f)).unwrap_or_default()
}

fn crews_page(app: &AppHandle) -> Option<WebviewWindow> {
    let window = app.get_webview_window("main")?;
    let page = window.url().ok()?;
    let server = crate::this_pc::server(app);
    crate::microphone::may_listen(&page, crate::port(), server.as_ref()).then_some(window)
}

fn tell(app: &AppHandle, event: &str, detail: &Value) {
    let Some(window) = crews_page(app) else { return };
    let script = format!("window.dispatchEvent(new CustomEvent('{event}', {{ detail: {detail} }}))");
    if let Err(e) = window.eval(&script) {
        eprintln!("crew: could not reach the page: {e}");
    }
}

pub fn offer(app: &AppHandle) {
    let Some(window) = crews_page(app) else { return };
    let names: Vec<String> = tools(app).into_iter().map(|t| t.name).collect();
    let names = json!(names);
    let script = format!("window.__CREW_PC_TOOLS__ = {names}; window.dispatchEvent(new CustomEvent('crew:pc-tools'))");
    if let Err(e) = window.eval(&script) {
        eprintln!("crew: could not offer this PC's tools: {e}");
    }
}

pub fn listen(app: &AppHandle) {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let http = reqwest::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none()).build().unwrap_or_default();
    let handle = app.clone();
    app.listen_any(CALL, move |event| {
        let Ok(call) = serde_json::from_str::<Value>(event.payload()) else { return };
        if crews_page(&handle).is_none() {
            return;
        }
        let (app, http) = (handle.clone(), http.clone());
        tauri::async_runtime::spawn(async move {
            let found = tools(&app).into_iter().find(|t| call["tool"] == t.name.as_str());
            let mut reply = match found {
                Some(tool) => pc_tools::forward(&http, &tool.url, &call).await,
                None => Err("This PC does not have that tool.".into()),
            }
            .unwrap_or_else(|error| json!({ "error": error }));
            reply["id"] = call["id"].clone();
            tell(&app, "crew:pc-reply", &reply);
        });
    });
    let handle = app.clone();
    app.listen_any(READY, move |_| offer(&handle));
}

pub fn open(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(WINDOW) {
        let _ = window.set_focus();
        return;
    }
    let built = WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::App("tools.html".into())).title("Local tools").inner_size(520.0, 520.0).build();
    if let Err(e) = built {
        eprintln!("crew: could not open the tools window: {e}");
    }
}

fn asked_by_the_tools_window(window: &WebviewWindow) -> Result<(), String> {
    let local = window.url().is_ok_and(|u: Url| u.host_str() == Some("tauri.localhost"));
    (local && window.label() == WINDOW).then_some(()).ok_or_else(|| "Only the app's own window can do this.".into())
}

fn listed(app: &AppHandle) -> Value {
    json!(tools(app).iter().map(|t| json!({ "name": t.name, "url": t.url.as_str() })).collect::<Vec<_>>())
}

fn change(app: &AppHandle, with: impl FnOnce(&mut Vec<Tool>)) -> Result<Value, String> {
    let file = file(app)?;
    let mut all = pc_tools::load(&file);
    with(&mut all);
    pc_tools::save(&file, &all).map_err(|e| format!("Could not save: {e}"))?;
    offer(app);
    Ok(listed(app))
}

#[tauri::command]
pub async fn list_tools(window: WebviewWindow) -> Result<Value, String> {
    asked_by_the_tools_window(&window)?;
    Ok(listed(window.app_handle()))
}

#[tauri::command]
pub async fn add_tool(window: WebviewWindow, name: String, address: String) -> Result<Value, String> {
    asked_by_the_tools_window(&window)?;
    let added = pc_tools::tool(&name, &address)?;
    let kept = tools(window.app_handle()).iter().filter(|t| t.name != added.name).count();
    if kept >= pc_tools::MOST {
        return Err(format!("The list holds up to {} tools.", pc_tools::MOST));
    }
    change(window.app_handle(), |all| {
        all.retain(|t| t.name != added.name);
        all.push(added);
    })
}

#[tauri::command]
pub async fn remove_tool(window: WebviewWindow, name: String) -> Result<Value, String> {
    asked_by_the_tools_window(&window)?;
    change(window.app_handle(), |all| all.retain(|t| t.name != name))
}
