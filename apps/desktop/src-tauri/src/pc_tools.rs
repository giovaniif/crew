use std::{fs, io, path::Path, time::Duration};

use serde_json::{json, Value};
use tauri::Url;

const ANSWER_MAX: usize = 10 * 1024 * 1024;

pub const MOST: usize = 16;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Tool {
    pub name: String,
    pub url: Url,
}

pub fn tool(name: &str, address: &str) -> Result<Tool, String> {
    let name = name.trim().to_ascii_lowercase().replace([' ', '_'], "-");
    if name.is_empty() || name.len() > 32 || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("Give it a short name with letters, numbers and dashes, such as figma.".into());
    }
    let url = Url::parse(address.trim()).map_err(|_| "That is not an address.".to_string())?;
    let local = matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"));
    if url.scheme() != "http" || !local || url.port().is_none() {
        return Err("The address must be on this PC, such as http://127.0.0.1:3845/mcp.".into());
    }
    Ok(Tool { name, url })
}

pub fn load(file: &Path) -> Vec<Tool> {
    let saved: Value = fs::read_to_string(file).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    saved.as_array().into_iter().flatten().filter_map(|t| tool(t["name"].as_str()?, t["url"].as_str()?).ok()).collect()
}

pub fn save(file: &Path, tools: &[Tool]) -> io::Result<()> {
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir)?;
    }
    let list: Vec<Value> = tools.iter().map(|t| json!({ "name": t.name, "url": t.url.as_str() })).collect();
    fs::write(file, Value::from(list).to_string())
}

pub fn messages(stream: bool, body: &[u8]) -> Vec<Value> {
    if !stream {
        return match serde_json::from_slice(body) {
            Ok(Value::Array(list)) => list,
            Ok(one) => vec![one],
            Err(_) => Vec::new(),
        };
    }
    let text = String::from_utf8_lossy(body).replace("\r\n", "\n").replace('\r', "\n");
    let events = text.split_inclusive("\n\n").filter(|e| e.ends_with("\n\n"));
    events
        .filter_map(|event| {
            let data: Vec<&str> = event.lines().filter_map(|l| l.strip_prefix("data:")).map(str::trim_start).collect();
            serde_json::from_str(&data.join("\n")).ok()
        })
        .collect()
}

pub async fn forward(http: &reqwest::Client, url: &Url, call: &Value) -> Result<Value, String> {
    let body = &call["body"];
    if call["end"] == true {
        let mut request = http.delete(url.as_str()).timeout(Duration::from_secs(5));
        for (field, header) in [("session", "mcp-session-id"), ("version", "mcp-protocol-version")] {
            if let Some(value) = call[field].as_str() {
                request = request.header(header, value);
            }
        }
        let status = request.send().await.map_err(|_| "Nothing answers for that local tool. Is the app running?".to_string())?.status();
        return Ok(json!({ "status": status.as_u16(), "messages": [] }));
    }
    let mut request = http
        .post(url.as_str())
        .header("accept", "application/json, text/event-stream")
        .header("content-type", "application/json")
        .timeout(Duration::from_secs(600))
        .body(body.to_string());
    for (field, header) in [("session", "mcp-session-id"), ("version", "mcp-protocol-version")] {
        if let Some(value) = call[field].as_str() {
            request = request.header(header, value);
        }
    }
    let mut response = request.send().await.map_err(|_| "Nothing answers for that local tool. Is the app running?".to_string())?;
    let status = response.status();
    let header = |name: &str| response.headers().get(name).and_then(|v| v.to_str().ok()).map(str::to_string);
    let session = header("mcp-session-id");
    let stream = header("content-type").is_some_and(|c| c.to_ascii_lowercase().starts_with("text/event-stream"));
    let wanted = body.get("method").and(body.get("id"));
    let mut read = Vec::new();
    while status.is_success() {
        let Some(chunk) = response.chunk().await.map_err(|_| "Its answer was cut off.".to_string())? else { break };
        read.extend_from_slice(&chunk);
        if read.len() > ANSWER_MAX {
            return Err("Its answer is too large.".into());
        }
        if stream && wanted.is_some_and(|id| messages(true, &read).iter().any(|m| &m["id"] == id && m.get("method").is_none())) {
            break;
        }
    }
    Ok(json!({ "status": status.as_u16(), "session": session, "messages": messages(stream, &read) }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_addresses_on_this_pc_are_taken() {
        assert_eq!(tool(" Figma Dev ", "http://127.0.0.1:3845/mcp").unwrap().name, "figma-dev");
        assert!(tool("figma", "http://localhost:3845/mcp").is_ok());
        for bad in ["https://mcp.figma.com/mcp", "http://192.168.0.2:3845/mcp", "http://127.0.0.1.evil.example:1/", "file:///c:/x", "http://127.0.0.1/mcp"] {
            assert!(tool("figma", bad).is_err(), "{bad}");
        }
        assert!(tool("a/b", "http://127.0.0.1:1/").is_err());
    }

    #[test]
    fn the_list_is_kept() {
        let file = std::env::temp_dir().join(format!("crew-tools-{}", std::process::id())).join("tools.json");
        assert!(load(&file).is_empty());
        let tools = vec![tool("figma", "http://127.0.0.1:3845/mcp").unwrap()];
        save(&file, &tools).unwrap();
        assert_eq!(load(&file), tools);
        fs::remove_dir_all(file.parent().unwrap()).unwrap();
    }

    #[test]
    fn answers_are_read_whole_or_as_events() {
        assert_eq!(messages(false, br#"{"id":1}"#).len(), 1);
        let events = b"event: message\r\ndata: {\"id\":1}\r\n\r\ndata: {\"id\":2}\n\ndata: {\"id\":3}";
        assert_eq!(messages(true, events).iter().map(|m| m["id"].as_u64().unwrap()).collect::<Vec<_>>(), [1, 2]);
    }
}
