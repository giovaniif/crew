use anyhow::{bail, Result};

pub fn socket_url(address: &str) -> Result<String> {
    let address = address.trim();
    if address.chars().any(|c| c.is_whitespace() || c.is_control()) {
        bail!("the address cannot contain spaces");
    }
    if let Some(rest) = address.strip_prefix("ws://") {
        if rest.is_empty() {
            bail!("the address needs a host");
        }
        return Ok(address.to_string());
    }
    let (scheme, rest) = address.split_once("://").unwrap_or(("", address));
    if !["https", "wss"].iter().any(|known| scheme.eq_ignore_ascii_case(known)) {
        bail!("a host's address starts with https://");
    }
    let (authority, path) = rest.split_once('/').unwrap_or((rest, ""));
    if authority.is_empty() || authority.contains('@') {
        bail!("the address needs a host, such as https://crew.example.ts.net");
    }
    if !matches!(path, "" | "ws") || authority.contains(['?', '#']) {
        let authority = authority.split(['?', '#']).next().unwrap_or_default();
        bail!("use the address alone, such as https://{authority}");
    }
    Ok(format!("wss://{authority}/ws"))
}

pub fn packed(url: &str) -> String {
    format!("{url}{}pack=1", if url.contains('?') { '&' } else { '?' })
}

pub fn computer_screen(url: &str, control: bool) -> Result<String> {
    let Some(root) = url.split('?').next().and_then(|u| u.strip_suffix("/ws")) else {
        bail!("this host's address leads to no computer");
    };
    Ok(format!("{root}/computer/screen?control={control}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_computer_is_beside_the_socket() {
        assert_eq!(computer_screen("wss://box:8443/ws", true).unwrap(), "wss://box:8443/computer/screen?control=true");
        assert_eq!(computer_screen("ws://127.0.0.1:5000/ws?x=1", false).unwrap(), "ws://127.0.0.1:5000/computer/screen?control=false");
        assert!(computer_screen("ws://127.0.0.1:5000", false).is_err());
    }

    #[test]
    fn an_https_address_opens_its_socket() {
        for typed in ["https://crew.example.ts.net", " https://crew.example.ts.net/ ", "wss://crew.example.ts.net/ws", "HTTPS://crew.example.ts.net"] {
            assert_eq!(socket_url(typed).unwrap(), "wss://crew.example.ts.net/ws");
        }
        assert_eq!(socket_url("https://box:8443").unwrap(), "wss://box:8443/ws");
        assert_eq!(socket_url("ws://127.0.0.1:47726/ws").unwrap(), "ws://127.0.0.1:47726/ws");
    }

    #[test]
    fn other_addresses_are_refused() {
        for typed in [
            "",
            "http://box",
            "box",
            "https://",
            "https:///ws",
            "https://me:secret@box",
            "https://box/some/page",
            "https://a b",
            "https://box?x=y",
            "https://box#x",
            "https://box/?x=y",
            "ws://",
        ] {
            assert!(socket_url(typed).is_err(), "{typed}");
        }
    }

    #[test]
    fn packing_is_asked_for_in_the_query() {
        assert_eq!(packed("wss://box/ws"), "wss://box/ws?pack=1");
        assert_eq!(packed("ws://box/ws?a=b"), "ws://box/ws?a=b&pack=1");
    }
}
