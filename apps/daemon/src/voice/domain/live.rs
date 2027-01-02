use serde_json::{json, Value};

pub const VERSION: &str = "1";

pub const SIZE_MB: u32 = 831;
const LARGEST_AUDIO: usize = 256 * 1024;

pub const LANGUAGES: [&str; 25] =
    ["bg", "cs", "da", "de", "el", "en", "es", "et", "fi", "fr", "hr", "hu", "it", "lt", "lv", "mt", "nl", "pl", "pt", "ro", "ru", "sk", "sl", "sv", "uk"];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role {
    Listen,
    Speak,
}

impl Role {
    pub fn mode(self) -> &'static str {
        match self {
            Role::Listen => "listen",
            Role::Speak => "speak",
        }
    }

    pub fn reply(self) -> &'static str {
        match self {
            Role::Listen => "voice.live",
            Role::Speak => "voice.audio",
        }
    }
}

#[derive(Debug, PartialEq)]
pub enum Ask {
    Warm(Vec<Role>),
    Begin { role: Role, id: String, line: Value },
    Carry { role: Role, id: String, line: Value },
    Drop { role: Role, id: String, line: Value },
}

pub fn ask(msg: &Value) -> Option<Ask> {
    let id = msg["id"].as_str().unwrap_or("").to_string();
    let line = |op: &str| json!({ "op": op, "id": id });
    let asked = match msg["op"].as_str()? {
        "voice.live.warm" => return Some(Ask::Warm(if msg["speak"] == true { vec![Role::Listen, Role::Speak] } else { vec![Role::Listen] })),
        "voice.live.start" => Ask::Begin { role: Role::Listen, line: line("start"), id: id.clone() },
        "voice.live.audio" => {
            let mut line = line("audio");
            let data = msg["data"].as_str().filter(|d| d.len() <= LARGEST_AUDIO);
            line["data"] = json!(data.unwrap_or(""));
            Ask::Carry { role: Role::Listen, line, id: id.clone() }
        }
        "voice.live.stop" => Ask::Carry { role: Role::Listen, line: line("stop"), id: id.clone() },
        "voice.live.cancel" => Ask::Drop { role: Role::Listen, line: line("cancel"), id: id.clone() },
        "voice.speak" => {
            let mut line = line("speak");
            for key in ["text", "language", "voice", "speed"] {
                line[key] = msg[key].clone();
            }
            Ask::Begin { role: Role::Speak, line, id: id.clone() }
        }
        "voice.speak.cancel" => Ask::Drop { role: Role::Speak, line: line("cancel"), id: id.clone() },
        _ => return None,
    };
    (!id.is_empty()).then_some(asked)
}

pub fn ends(kind: &str) -> bool {
    matches!(kind, "done" | "spoken" | "error")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_reaches_the_right_helper_with_only_what_it_needs() {
        assert_eq!(
            ask(&json!({ "op": "voice.live.audio", "id": "a", "data": "AAA=", "host": "h1" })),
            Some(Ask::Carry { role: Role::Listen, id: "a".into(), line: json!({ "op": "audio", "id": "a", "data": "AAA=" }) })
        );
        assert_eq!(
            ask(&json!({ "op": "voice.speak", "id": "b", "text": "oi", "language": "pt", "voice": 2, "speed": 1.1 })),
            Some(Ask::Begin {
                role: Role::Speak,
                id: "b".into(),
                line: json!({ "op": "speak", "id": "b", "text": "oi", "language": "pt", "voice": 2, "speed": 1.1 })
            })
        );
        assert_eq!(ask(&json!({ "op": "voice.live.warm" })), Some(Ask::Warm(vec![Role::Listen])));
        assert_eq!(ask(&json!({ "op": "voice.live.warm", "speak": true })), Some(Ask::Warm(vec![Role::Listen, Role::Speak])));
        assert_eq!(ask(&json!({ "op": "voice.live.start" })), None);
        assert_eq!(ask(&json!({ "op": "voice.status", "id": "a" })), None);
    }

    #[test]
    fn a_line_ends_when_it_is_done_spoken_or_failed() {
        assert!(ends("done") && ends("spoken") && ends("error"));
        assert!(!ends("partial") && !ends("final") && !ends("audio"));
    }
}
