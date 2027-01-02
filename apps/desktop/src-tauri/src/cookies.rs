use serde_json::Value;
use tauri::webview::{cookie, Cookie};

pub const MOST: usize = 20_000;

#[derive(Debug, PartialEq, Eq)]
pub struct Saved {
    pub name: String,
    pub value: String,
    pub domain: String,
    pub path: String,
    pub secure: bool,
    pub http_only: bool,
    pub expires: Option<i64>,
}

impl Saved {
    pub fn cookie(self) -> Cookie<'static> {
        let mut built = cookie::Cookie::build((self.name, self.value)).domain(self.domain).path(self.path).secure(self.secure).http_only(self.http_only);
        if let Some(at) = self.expires.and_then(|s| cookie::time::OffsetDateTime::from_unix_timestamp(s).ok()) {
            built = built.expires(at);
        }
        built.build()
    }
}

fn from_json(item: &Value) -> Option<Saved> {
    Some(Saved {
        name: item["name"].as_str()?.to_string(),
        value: item["value"].as_str()?.to_string(),
        domain: item["domain"].as_str()?.to_string(),
        path: item["path"].as_str().unwrap_or("/").to_string(),
        secure: item["secure"].as_bool().unwrap_or(false),
        http_only: item["httpOnly"].as_bool().unwrap_or(false),
        expires: item["expirationDate"].as_f64().map(|s| s as i64),
    })
}

fn from_line(line: &str) -> Option<Saved> {
    let (line, http_only) = match line.strip_prefix("#HttpOnly_") {
        Some(rest) => (rest, true),
        None => (line, false),
    };
    if line.starts_with('#') {
        return None;
    }
    let mut fields = line.split('\t');
    let domain = fields.next()?.to_string();
    let _subdomains = fields.next()?;
    let path = fields.next()?.to_string();
    let secure = fields.next()?.eq_ignore_ascii_case("true");
    let expires = fields.next()?.parse::<i64>().ok().filter(|s| *s > 0);
    let name = fields.next()?.to_string();
    let value = fields.next()?.to_string();
    Some(Saved { name, value, domain, path, secure, http_only, expires })
}

pub fn read(file: &str) -> Vec<Saved> {
    let text = file.trim_start_matches('\u{feff}').trim_start();
    let found: Vec<Saved> = match serde_json::from_str::<Value>(text) {
        Ok(Value::Array(items)) => items.iter().filter_map(from_json).collect(),
        _ => text.lines().filter_map(|l| from_line(l.trim_end_matches('\r'))).collect(),
    };
    found.into_iter().take(MOST).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_netscape_file_and_a_json_export_are_read() {
        let netscape =
            "# Netscape HTTP Cookie File\r\n#HttpOnly_.example.com\tTRUE\t/\tTRUE\t2000000000\tsid\tabc\r\nexample.com\tFALSE\t/a\tFALSE\t0\tt\t1\r\n";
        let json = r#"[{"name":"sid","value":"abc","domain":".example.com","secure":true,"httpOnly":true,"expirationDate":2000000000.5}]"#;
        let first = Saved {
            name: "sid".into(),
            value: "abc".into(),
            domain: ".example.com".into(),
            path: "/".into(),
            secure: true,
            http_only: true,
            expires: Some(2_000_000_000),
        };
        let read_netscape = read(netscape);
        assert_eq!(read_netscape.len(), 2);
        assert_eq!(read_netscape[0], first);
        assert_eq!(read_netscape[1].expires, None);
        assert_eq!(read(json), vec![first]);
        assert!(read("hello").is_empty());
    }
}
