use anyhow::{ensure, Context, Result};

pub struct Names {
    scheme: String,
    before: String,
    after: String,
}

impl Names {
    pub fn parse(template: &str) -> Result<Names> {
        let template = template.trim().trim_end_matches('/');
        let (scheme, host) = template.split_once("://").context("it needs https://")?;
        ensure!(matches!(scheme, "http" | "https"), "it needs https://");
        let (before, after) = host.split_once("{port}").context("it needs {port} in the host name")?;
        ensure!(
            !host.contains('/') && !after.contains("{port}") && !after.starts_with(|c: char| c.is_ascii_digit()),
            "{{port}} goes in the host name, once, and nothing follows the name"
        );
        Ok(Names { scheme: scheme.into(), before: before.to_ascii_lowercase(), after: after.to_ascii_lowercase() })
    }

    pub fn origin(&self, port: u16) -> String {
        format!("{}://{}{port}{}", self.scheme, self.before, self.after)
    }

    pub fn port(&self, host: &str) -> Option<u16> {
        let host = host.to_ascii_lowercase();
        let digits = host.strip_prefix(&self.before)?.strip_suffix(&self.after)?;
        let port = digits.parse().ok()?;
        (digits == format!("{port}")).then_some(port)
    }
    pub fn template(&self) -> String {
        format!("{}://{}{{port}}{}", self.scheme, self.before, self.after)
    }

    pub fn is_https(&self) -> bool {
        self.scheme == "https"
    }

    pub fn cookie(&self) -> &'static str {
        if self.is_https() {
            "__Host-crew-preview"
        } else {
            "crew-preview"
        }
    }
}

pub fn local_path(path: &str) -> &str {
    let ok = path.starts_with('/') && !path[1..].starts_with(['/', '\\']) && !path.contains(|c: char| c.is_control());
    if ok {
        path
    } else {
        "/"
    }
}

pub fn unescape(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        let hex = (b[i] == b'%').then(|| b.get(i + 1..i + 3)).flatten().and_then(|h| std::str::from_utf8(h).ok()).and_then(|h| u8::from_str_radix(h, 16).ok());
        out.push(hex.unwrap_or(b[i]));
        i += if hex.is_some() { 3 } else { 1 };
    }
    String::from_utf8_lossy(&out).into_owned()
}

pub fn escape(path: &str) -> String {
    path.bytes().map(|b| if b.is_ascii_alphanumeric() || b"/-._~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_is_one_port_and_nothing_else() {
        let n = Names::parse("https://crew-{port}.example.com/").unwrap();
        assert_eq!(n.origin(5173), "https://crew-5173.example.com");
        assert_eq!(n.port("Crew-5173.example.com"), Some(5173));
        for host in [
            "crew-05173.example.com",
            "crew-99999.example.com",
            "crew-.example.com",
            "crew-5173.example.com.evil.com",
            "crew-5173.example.org",
            "crew.example.com",
            "crew-+5173.example.com",
            "",
        ] {
            assert_eq!(n.port(host), None, "{host}");
        }
        for bad in [
            "crew-{port}.example.com",
            "https://crew.example.com",
            "https://crew.example.com/{port}",
            "https://{port}.{port}.example.com",
            "ftp://{port}.example.com",
        ] {
            assert!(Names::parse(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn a_way_back_stays_on_the_preview() {
        assert_eq!(local_path("/a?b=1&c#d"), "/a?b=1&c#d");
        for bad in ["//evil.com", "/\\evil.com", "https://evil.com", "", "/a\r\nSet-Cookie: x"] {
            assert_eq!(local_path(bad), "/", "{bad:?}");
        }
        assert_eq!(unescape("%2Fa%3Fb%3D1%25"), "/a?b=1%");
        assert_eq!(unescape("%zz%"), "%zz%");
    }
}
