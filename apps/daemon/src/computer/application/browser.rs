use std::sync::Arc;
use std::time::Duration;

use anyhow::{bail, Context, Result};
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio_tungstenite::tungstenite::Message as Cdp;

use crate::app::App;
use crate::computer::infra::desktop::Chrome;

const CDP_TIMEOUT: Duration = Duration::from_secs(15);
const GRAB_TIMEOUT: Duration = Duration::from_secs(120);

const GRAB_SCRIPT: &str = r#"new Promise((resolve) => {
  const prev = document.getElementById('__crew_grab_root');
  if (prev) prev.remove();
  const root = document.createElement('div');
  root.id = '__crew_grab_root';
  root.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;font-family:system-ui,-apple-system,sans-serif;';
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;border:2px solid #2563eb;background:rgba(37,99,235,0.12);border-radius:3px;pointer-events:none;transition:all 40ms ease;display:none;';
  const tip = document.createElement('div');
  tip.style.cssText = 'position:fixed;background:#0f172a;color:#fff;font-size:11px;line-height:1.3;padding:3px 7px;border-radius:4px;white-space:nowrap;pointer-events:none;display:none;max-width:420px;overflow:hidden;text-overflow:ellipsis;';
  const banner = document.createElement('div');
  banner.textContent = 'Click an element to grab it · Esc to cancel';
  banner.style.cssText = 'position:fixed;top:10px;left:50%;transform:translateX(-50%);background:#0f172a;color:#fff;font-size:12px;padding:6px 12px;border-radius:999px;box-shadow:0 4px 14px rgba(0,0,0,0.25);pointer-events:none;';
  root.append(box, tip, banner);
  document.documentElement.appendChild(root);

  const sourceOf = (el) => {
    let cur = el;
    while (cur && cur.nodeType === 1) {
      if (cur.dataset) {
        const f = cur.dataset.sourceFile || cur.dataset.astroSourceFile || cur.dataset.source || cur.dataset.file;
        if (f) return { sourceFile: f, sourceLine: Number(cur.dataset.sourceLine || 0) || null, componentName: cur.dataset.component || null };
      }
      if (cur.__svelte_meta && cur.__svelte_meta.loc) {
        const loc = cur.__svelte_meta.loc;
        return { sourceFile: loc.file || null, sourceLine: loc.line || null, componentName: null };
      }
      if (cur.__vueParentComponent && cur.__vueParentComponent.type) {
        const t = cur.__vueParentComponent.type;
        if (t.__file) return { sourceFile: t.__file, sourceLine: null, componentName: t.name || t.__name || null };
      }
      const key = Object.keys(cur).find((k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
      if (key) {
        let fiber = cur[key];
        while (fiber) {
          const src = fiber._debugSource || (fiber._debugOwner && fiber._debugOwner._debugSource);
          const type = fiber.type;
          const name = typeof type === 'function' ? (type.displayName || type.name || null) : (type && type.displayName) || null;
          if (src && src.fileName) {
            return { sourceFile: src.fileName, sourceLine: src.lineNumber || null, componentName: name };
          }
          if (name && /^[A-Z]/.test(name)) {
            return { sourceFile: null, sourceLine: null, componentName: name };
          }
          fiber = fiber.return;
        }
      }
      cur = cur.parentElement;
    }
    return { sourceFile: null, sourceLine: null, componentName: null };
  };

  const selectorOf = (el) => {
    if (el.id) return '#' + CSS.escape(el.id);
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && parts.length < 5) {
      let part = cur.tagName.toLowerCase();
      if (cur.id) {
        parts.unshift('#' + CSS.escape(cur.id));
        break;
      }
      const cls = Array.from(cur.classList || []).slice(0, 2).map((c) => '.' + CSS.escape(c)).join('');
      if (cls) part += cls;
      else if (cur.parentElement) {
        const same = Array.from(cur.parentElement.children).filter((c) => c.tagName === cur.tagName);
        if (same.length > 1) part += ':nth-of-type(' + (same.indexOf(cur) + 1) + ')';
      }
      parts.unshift(part);
      cur = cur.parentElement;
    }
    return parts.join(' > ');
  };

  const labelOf = (el) => {
    const src = sourceOf(el);
    const tag = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '');
    const where = src.sourceFile ? src.sourceFile.split('/').slice(-2).join('/') + (src.sourceLine ? ':' + src.sourceLine : '') : (src.componentName || '');
    return where ? tag + ' · ' + where : tag;
  };

  const cleanup = () => {
    window.removeEventListener('mousemove', onMove, true);
    window.removeEventListener('click', onClick, true);
    window.removeEventListener('keydown', onKey, true);
    root.remove();
  };

  const onMove = (e) => {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || root.contains(el)) return;
    const r = el.getBoundingClientRect();
    box.style.display = 'block';
    box.style.left = r.left + 'px';
    box.style.top = r.top + 'px';
    box.style.width = r.width + 'px';
    box.style.height = r.height + 'px';
    tip.textContent = labelOf(el);
    tip.style.display = 'block';
    tip.style.left = Math.max(8, Math.min(window.innerWidth - 260, r.left)) + 'px';
    tip.style.top = (r.top > 28 ? r.top - 24 : r.bottom + 6) + 'px';
  };

  const onClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const el = document.elementFromPoint(e.clientX, e.clientY);
    cleanup();
    if (!el) return resolve({ cancelled: true });
    const src = sourceOf(el);
    const rect = el.getBoundingClientRect();
    resolve({
      cancelled: false,
      url: location.href,
      title: document.title,
      tag: el.tagName.toLowerCase(),
      id: el.id || null,
      classes: Array.from(el.classList || []),
      selector: selectorOf(el),
      text: (el.innerText || el.textContent || '').trim().slice(0, 240),
      html: (el.outerHTML || '').slice(0, 600),
      sourceFile: src.sourceFile,
      sourceLine: src.sourceLine,
      componentName: src.componentName,
      rect: { x: Math.round(rect.left), y: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) },
    });
  };

  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
      resolve({ cancelled: true });
    }
  };

  window.addEventListener('mousemove', onMove, true);
  window.addEventListener('click', onClick, true);
  window.addEventListener('keydown', onKey, true);
})"#;

struct CdpClient {
    ws: Chrome,
    next_id: u64,
}

impl CdpClient {
    async fn connect(app: &Arc<App>) -> Result<Self> {
        let app = app.clone();
        let ws = tokio::spawn(async move { app.computer.browser().await }).await??;
        Ok(Self { ws, next_id: 1 })
    }

    async fn call(&mut self, method: &str, params: Value, session_id: Option<&str>, wait: Duration) -> Result<Value> {
        let id = self.next_id;
        self.next_id += 1;
        let mut req = json!({ "id": id, "method": method, "params": params });
        if let Some(sid) = session_id {
            req["sessionId"] = json!(sid);
        }
        self.ws.send(Cdp::Text(req.to_string().into())).await?;
        let deadline = tokio::time::Instant::now() + wait;
        loop {
            let left = deadline.saturating_duration_since(tokio::time::Instant::now());
            if left.is_zero() {
                bail!("browser timed out on {method}");
            }
            let Some(msg) = tokio::time::timeout(left, self.ws.next()).await.context("browser timed out")? else {
                bail!("browser closed the connection");
            };
            let Cdp::Text(text) = msg? else { continue };
            let val: Value = serde_json::from_str(&text)?;
            if val.get("id").and_then(Value::as_u64) != Some(id) {
                continue;
            }
            if let Some(err) = val.get("error") {
                bail!("{}", err["message"].as_str().unwrap_or("browser error"));
            }
            return Ok(val["result"].clone());
        }
    }

    async fn active_page(&mut self) -> Result<(String, String, String)> {
        let targets = self.call("Target.getTargets", json!({}), None, CDP_TIMEOUT).await?;
        let list = targets["targetInfos"].as_array().cloned().unwrap_or_default();
        let page = list
            .iter()
            .find(|t| t["type"] == "page" && !t["url"].as_str().unwrap_or("").starts_with("devtools://"))
            .or_else(|| list.iter().find(|t| t["type"] == "page"));
        let (target_id, url, title) = match page {
            Some(t) => {
                (t["targetId"].as_str().unwrap_or("").to_string(), t["url"].as_str().unwrap_or("").to_string(), t["title"].as_str().unwrap_or("").to_string())
            }
            None => {
                let created = self.call("Target.createTarget", json!({ "url": "about:blank" }), None, CDP_TIMEOUT).await?;
                (created["targetId"].as_str().unwrap_or("").to_string(), "about:blank".into(), String::new())
            }
        };
        let attached = self.call("Target.attachToTarget", json!({ "targetId": target_id, "flatten": true }), None, CDP_TIMEOUT).await?;
        let session_id = attached["sessionId"].as_str().context("could not attach to browser tab")?.to_string();
        Ok((session_id, url, title))
    }
}

pub async fn open(app: &Arc<App>, url: Option<&str>) -> Result<Value> {
    let mut cdp = CdpClient::connect(app).await?;
    let (sid, mut current_url, mut title) = cdp.active_page().await?;
    if let Some(target) = url.filter(|u| !u.trim().is_empty()) {
        cdp.call("Page.navigate", json!({ "url": target }), Some(&sid), CDP_TIMEOUT).await?;
        current_url = target.to_string();
        title = String::new();
    }
    Ok(json!({ "url": current_url, "title": title }))
}

pub async fn navigate(app: &Arc<App>, action: &str, url: Option<&str>) -> Result<Value> {
    let mut cdp = CdpClient::connect(app).await?;
    let (sid, mut current_url, mut title) = cdp.active_page().await?;
    match action {
        "reload" => {
            cdp.call("Page.reload", json!({}), Some(&sid), CDP_TIMEOUT).await?;
        }
        "back" | "forward" => {
            let hist = cdp.call("Page.getNavigationHistory", json!({}), Some(&sid), CDP_TIMEOUT).await?;
            let idx = hist["currentIndex"].as_i64().unwrap_or(0);
            let entries = hist["entries"].as_array().cloned().unwrap_or_default();
            let next = if action == "back" { idx - 1 } else { idx + 1 };
            if let Some(entry) = usize::try_from(next).ok().and_then(|i| entries.get(i)) {
                if let Some(entry_id) = entry["id"].as_i64() {
                    cdp.call("Page.navigateToHistoryEntry", json!({ "entryId": entry_id }), Some(&sid), CDP_TIMEOUT).await?;
                    current_url = entry["url"].as_str().unwrap_or(&current_url).to_string();
                    title = entry["title"].as_str().unwrap_or(&title).to_string();
                }
            }
        }
        _ => {
            let target = url.context("missing url")?;
            cdp.call("Page.navigate", json!({ "url": target }), Some(&sid), CDP_TIMEOUT).await?;
            current_url = target.to_string();
        }
    }
    Ok(json!({ "url": current_url, "title": title }))
}

pub async fn screenshot(app: &Arc<App>) -> Result<Value> {
    let mut cdp = CdpClient::connect(app).await?;
    let (sid, url, title) = cdp.active_page().await?;
    let shot = cdp.call("Page.captureScreenshot", json!({ "format": "jpeg", "quality": 85 }), Some(&sid), CDP_TIMEOUT).await?;
    let data = shot["data"].as_str().context("browser returned no screenshot")?;
    Ok(json!({
        "dataUrl": format!("data:image/jpeg;base64,{data}"),
        "url": url,
        "title": title,
    }))
}

pub async fn grab(app: &Arc<App>) -> Result<Value> {
    let mut cdp = CdpClient::connect(app).await?;
    let (sid, _, _) = cdp.active_page().await?;
    let res = cdp.call("Runtime.evaluate", json!({ "expression": GRAB_SCRIPT, "awaitPromise": true, "returnByValue": true }), Some(&sid), GRAB_TIMEOUT).await?;
    if let Some(exc) = res.get("exceptionDetails") {
        bail!("{}", exc["text"].as_str().unwrap_or("element grab failed"));
    }
    Ok(res["result"]["value"].clone())
}
