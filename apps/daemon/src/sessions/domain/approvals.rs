use serde_json::Value;

pub const TEXT_MAX: usize = 2_000;

pub fn clip(text: &str) -> String {
    if text.chars().count() <= TEXT_MAX {
        return text.to_string();
    }
    format!("{}…", text.chars().take(TEXT_MAX).collect::<String>())
}

pub struct Wait {
    pub sid: String,
    pub agent: Option<String>,
    pub who: String,
    pub place: Option<String>,
    pub place_label: String,
    pub answering: Vec<Value>,
    pub entry: Value,
}

pub fn asks(events: &[Value], request: &str, shown: impl Fn(&str) -> bool) -> bool {
    let ended = ["turn_started", "turn_completed", "fatal"];
    events
        .iter()
        .rev()
        .take_while(|e| !e["type"].as_str().is_some_and(|kind| ended.contains(&kind)))
        .find(|e| e["requestId"] == request)
        .is_some_and(|e| e["type"] == "approval_request" && e["title"].as_str().is_some_and(shown))
}

pub fn ago(ms: u64) -> String {
    let mins = (ms + 30_000) / 60_000;
    match (mins / 60, mins % 60) {
        (0, 0) => "under a minute".into(),
        (0, m) => format!("{m} min"),
        (h, 0) => format!("{h} h"),
        (h, m) => format!("{h} h {m} min"),
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn only_the_request_that_was_shown_can_be_answered() {
        let ask = |id: &str, title: &str| json!({ "type": "approval_request", "requestId": id, "title": title });
        let asked = |events: &[Value]| asks(events, "codex-3", |title| title == "ls");
        assert!(asked(&[ask("codex-3", "ls"), json!({ "type": "tool_started" })]));
        assert!(!asked(&[ask("codex-3", "ls"), json!({ "type": "approval_resolved", "requestId": "codex-3" })]));
        assert!(!asked(&[ask("codex-3", "rm -rf /")]), "a restarted engine counts from one again");
        assert!(!asked(&[ask("codex-3", "ls"), json!({ "type": "turn_completed" })]));
        assert!(!asked(&[ask("codex-4", "ls")]));
    }

    #[test]
    fn waits_read_in_minutes_and_hours() {
        assert_eq!(ago(10_000), "under a minute");
        assert_eq!(ago(15 * 60_000), "15 min");
        assert_eq!(ago(60 * 60_000), "1 h");
        assert_eq!(ago(90 * 60_000), "1 h 30 min");
    }
}
