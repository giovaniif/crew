use std::collections::HashMap;

use serde_json::{json, Value};

use crate::shared::text::line;

const PREVIEW: usize = 400;

const WHOLE_COMMAND: usize = 700;

pub const SHORT_TURN_MS: u64 = 60_000;

#[derive(Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(untagged)]
pub enum Device {
    Private(String),
    Named {
        token: String,
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        preview: bool,
    },
}

impl Device {
    pub(in crate::notifications) fn new(token: String, names: bool, preview: bool) -> Self {
        if names || preview {
            Self::Named { token, preview }
        } else {
            Self::Private(token)
        }
    }

    pub(in crate::notifications) fn token(&self) -> &str {
        match self {
            Self::Private(t) | Self::Named { token: t, .. } => t,
        }
    }
}

pub type Devices = HashMap<String, Device>;

#[derive(Default)]
pub struct Turn {
    pub(in crate::notifications) started: Option<u64>,
    said: String,
    error: String,
    pub(in crate::notifications) from_phone: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct News {
    pub(in crate::notifications) label: &'static str,
    pub(in crate::notifications) preview: String,
    pub(in crate::notifications) category: Option<&'static str>,
    pub(in crate::notifications) request: Option<String>,
    pub(in crate::notifications) finished: bool,
}

impl News {
    pub(in crate::notifications) fn told_only(self) -> Self {
        News { category: None, request: None, ..self }
    }

    fn new(label: &'static str, preview: String) -> Self {
        News { label, preview, category: None, request: None, finished: false }
    }
}

impl Turn {
    pub(in crate::notifications) fn hear(&mut self, event: &Value) {
        match event["type"].as_str() {
            Some("turn_started") => *self = Turn { started: event["at"].as_u64(), from_phone: self.from_phone, ..Turn::default() },
            Some("assistant_message") => {
                let said = plain(event["text"].as_str().unwrap_or_default());
                if !said.is_empty() {
                    self.said = said;
                }
            }
            Some("error") => self.error = line(event["message"].as_str().unwrap_or_default(), PREVIEW),
            _ => {}
        }
    }

    pub(in crate::notifications) fn news(&self, event: &Value) -> Option<News> {
        let title = event["title"].as_str().unwrap_or_default();
        Some(match event["type"].as_str()? {
            "approval_request" => match event["kind"].as_str() {
                Some("question") => News::new("Has a question", line(title, PREVIEW)),
                Some("command") => {
                    let whole = whole_command(title);
                    News {
                        category: whole.then_some("APPROVAL"),
                        request: event["requestId"].as_str().filter(|_| whole).map(str::to_string),
                        ..News::new("Wants to run a command", if whole { title.to_string() } else { line(title, PREVIEW) })
                    }
                }
                Some("edit") => News::new("Wants to edit files", line(title, PREVIEW)),
                _ => News::new("Needs your approval", line(title, PREVIEW)),
            },
            "turn_completed" if event["status"] == "completed" => {
                if !self.from_phone && self.took(event).is_some_and(|ms| ms < SHORT_TURN_MS) {
                    return None;
                }
                News { category: Some("REPLY"), finished: true, ..News::new("Reply ready", self.said.clone()) }
            }
            "turn_completed" if event["status"] == "failed" => News { category: Some("REPLY"), ..News::new("Couldn’t finish", self.error.clone()) },
            "fatal" => News::new("Stopped unexpectedly", line(event["message"].as_str().unwrap_or(&self.error), PREVIEW)),
            _ => return None,
        })
    }

    fn took(&self, event: &Value) -> Option<u64> {
        Some(event["at"].as_u64()?.saturating_sub(self.started?))
    }
}

fn hidden(c: char) -> bool {
    (c.is_control() && c != '\n' && c != '\t')
        || matches!(c,
            '\u{ad}' | '\u{34f}' | '\u{61c}' | '\u{115f}'..='\u{1160}' | '\u{17b4}'..='\u{17b5}' | '\u{180b}'..='\u{180f}'
            | '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{2800}' | '\u{3164}'
            | '\u{fe00}'..='\u{fe0f}' | '\u{feff}' | '\u{ffa0}' | '\u{fff0}'..='\u{fffb}'
            | '\u{1bca0}'..='\u{1bca3}' | '\u{1d173}'..='\u{1d17a}' | '\u{e0000}'..='\u{e0fff}')
}

fn whole_command(command: &str) -> bool {
    !command.trim().is_empty() && command.len() <= WHOLE_COMMAND && command.lines().count() <= 6 && !command.chars().any(hidden)
}

fn plain(markdown: &str) -> String {
    let mut fenced = false;
    let mut words = String::new();
    for row in markdown.lines() {
        let row = row.trim();
        if row.starts_with("```") || row.starts_with("~~~") {
            fenced = !fenced;
            continue;
        }
        if fenced || row.starts_with("|") || row.chars().all(|c| matches!(c, '-' | '*' | '_' | '=')) {
            continue;
        }
        let row = row.trim_start_matches(['#', '>']).trim_start();
        let row = row.strip_prefix("- ").or_else(|| row.strip_prefix("* ")).unwrap_or(row);
        words.push_str(&link_text(row).replace("**", "").replace("__", "").replace('`', ""));
        words.push(' ');
        if words.len() > PREVIEW * 4 {
            break;
        }
    }
    let whole = line(&words, PREVIEW + 1);
    if whole.chars().count() > PREVIEW {
        format!("{}…", line(&whole, PREVIEW - 1))
    } else {
        whole
    }
}

fn link_text(row: &str) -> String {
    let mut out = String::new();
    let mut rest = row;
    while let Some(open) = rest.find('[') {
        let Some(middle) = rest[open..].find("](").map(|at| open + at) else { break };
        let Some(close) = rest[middle..].find(')').map(|at| middle + at) else { break };
        out.push_str(rest[..open].trim_end_matches('!'));
        out.push_str(&rest[open + 1..middle]);
        rest = &rest[close + 1..];
    }
    out + rest
}

pub struct About {
    pub name: String,
    pub for_owner: bool,
    pub answerable: bool,
}

pub struct Notice {
    pub(in crate::notifications) devices: Devices,
    pub(in crate::notifications) session: String,
    pub(in crate::notifications) source: String,
    pub(in crate::notifications) seal: String,
    pub(in crate::notifications) news: News,
}

impl Notice {
    pub(in crate::notifications) fn payload(&self, id: &str, device: &Device) -> Value {
        let (names, preview) = match device {
            Device::Private(_) => (false, false),
            Device::Named { preview, .. } => (true, *preview && !self.news.preview.is_empty()),
        };
        let mut alert = json!({ "title": if names && !self.source.is_empty() { &self.source } else { "Crew" }, "body": self.news.label });
        if preview {
            alert["body"] = json!(self.news.preview);
            if !self.news.finished {
                alert["subtitle"] = json!(self.news.label);
            }
        }
        let mut payload = json!({
            "aps": {
                "alert": alert,
                "sound": "default",
                "thread-id": format!("{id}:{}", self.session),
                "relevance-score": if self.news.finished { 0.5 } else { 1.0 },
            },
            "registration": id,
            "sessionHash": self.session,
        });
        let category = self.news.category.filter(|category| preview || *category != "APPROVAL");
        if let Some(category) = category {
            payload["aps"]["category"] = json!(category);
        }
        if let Some(request) = self.news.request.as_ref().filter(|_| preview) {
            payload["request"] = json!(request);
            payload["seal"] = json!(self.seal);
        }
        payload
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn started() -> Turn {
        let mut turn = Turn::default();
        turn.hear(&json!({ "type": "turn_started", "at": 1_000 }));
        turn
    }

    fn done(at: u64) -> Value {
        json!({ "type": "turn_completed", "status": "completed", "at": at })
    }

    #[test]
    fn a_quick_answer_is_news_only_to_the_phone_that_asked() {
        let mut turn = started();
        assert_eq!(turn.news(&done(5_000)), None);
        assert!(turn.news(&done(61_000)).is_some());
        turn.from_phone = true;
        assert!(turn.news(&done(5_000)).is_some());
        turn.hear(&json!({ "type": "turn_started", "at": 9_000 }));
        assert!(turn.from_phone);
        assert!(Turn::default().news(&done(5_000)).is_some(), "a turn of unknown length is told");
        assert_eq!(turn.news(&json!({ "type": "turn_completed", "status": "interrupted", "at": 90_000 })), None);
    }

    #[test]
    fn the_preview_is_the_last_thing_said_in_plain_words() {
        let mut turn = started();
        turn.hear(&json!({ "type": "assistant_message", "text": "Looking." }));
        turn.hear(&json!({ "type": "assistant_message", "text": "## Done\n\n- **Fixed** the `parser`, see [the PR](https://x.test/1)\n```sh\nrm -rf x\n```\n| a |\n---\nShip it?" }));
        turn.hear(&json!({ "type": "assistant_message", "text": "" }));
        assert_eq!(turn.news(&done(90_000)).unwrap().preview, "Done Fixed the parser, see the PR Ship it?");
        turn.hear(&json!({ "type": "assistant_message", "text": "word ".repeat(400) }));
        let long = turn.news(&done(90_000)).unwrap().preview;
        assert!(long.ends_with('…') && long.chars().count() <= PREVIEW);
        turn.hear(&json!({ "type": "error", "message": "model\ndown" }));
        assert_eq!(turn.news(&json!({ "type": "turn_completed", "status": "failed" })).unwrap().preview, "model down");
        turn.hear(&json!({ "type": "turn_started", "at": 2 }));
        assert_eq!(turn.news(&done(90_000)).unwrap().preview, "");
    }

    #[test]
    fn a_command_can_be_answered_from_the_alert_only_when_all_of_it_shows() {
        let ask = |title: &str| Turn::default().news(&json!({ "type": "approval_request", "kind": "command", "requestId": "r1", "title": title })).unwrap();
        let whole = ask("cargo test\n&& git push");
        assert_eq!((whole.category, whole.request.as_deref(), whole.preview.as_str()), (Some("APPROVAL"), Some("r1"), "cargo test\n&& git push"));
        for title in
            ["", "echo \u{202e}hidden", "rm\u{ad} x", "ls\u{2028}rm x", "ls \u{e0041}", "echo \u{1b}[2K", &"x".repeat(WHOLE_COMMAND + 1), "a\nb\nc\nd\ne\nf\ng"]
        {
            let part = ask(title);
            assert_eq!((part.category, part.request), (None, None), "{title:?}");
        }
        let edit = Turn::default().news(&json!({ "type": "approval_request", "kind": "edit", "requestId": "r1", "title": "Edit a.rs" })).unwrap();
        assert_eq!((edit.category, edit.request), (None, None));
    }
}
