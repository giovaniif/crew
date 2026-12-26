use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use ring::digest;
use serde_json::Value;

pub fn of(request: &Value) -> String {
    let shown = format!("{}\n{}\n{}", request["requestId"].as_str().unwrap_or_default(), request["at"], request["title"].as_str().unwrap_or_default());
    URL_SAFE_NO_PAD.encode(digest::digest(&digest::SHA256, shown.as_bytes()))
}
