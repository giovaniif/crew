use axum::http::HeaderMap;

pub const APP_ORIGIN: &str = "tauri://localhost";

pub fn allowed_origins() -> Vec<String> {
    parse_origins(&std::env::var("YARD_ALLOW_ORIGIN").unwrap_or_default())
}

pub fn origin_ok(headers: &HeaderMap, port: u16) -> bool {
    let Some(origin) = headers.get("origin").and_then(|v| v.to_str().ok()) else {
        return true;
    };
    let origin = origin.trim_end_matches('/');
    if origin == format!("http://127.0.0.1:{port}") || origin == format!("http://localhost:{port}") {
        return true;
    }
    if origin == APP_ORIGIN || origin == "http://tauri.localhost" {
        return true;
    }
    allowed_origins().iter().any(|o| o == origin)
}

fn parse_origins(list: &str) -> Vec<String> {
    list.split(',').map(|o| o.trim().trim_end_matches('/')).filter(|o| !o.is_empty()).map(str::to_string).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allow_origin_is_a_trimmed_comma_list() {
        assert_eq!(
            parse_origins(" https://yard.example.com/ ,http://100.64.0.1:47717,, https://b.example//"),
            ["https://yard.example.com", "http://100.64.0.1:47717", "https://b.example"]
        );
        assert!(parse_origins("").is_empty());
        assert!(parse_origins(" , ").is_empty());
    }
}
