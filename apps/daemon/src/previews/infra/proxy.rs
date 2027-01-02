use std::net::{Ipv4Addr, Ipv6Addr};

use anyhow::Result;
use axum::body::Body;
use axum::extract::Request;
use axum::http::{header, HeaderMap, HeaderName, HeaderValue, StatusCode, Uri, Version};
use axum::response::Response;
use hyper_util::rt::TokioIo;
use tokio::net::TcpStream;
use tokio::sync::broadcast;

use crate::previews::domain::address::Names;

pub fn cookie_pairs(headers: &HeaderMap) -> impl Iterator<Item = &[u8]> {
    headers.get_all(header::COOKIE).iter().flat_map(|v| v.as_bytes().split(|b| *b == b';')).map(<[u8]>::trim_ascii)
}

pub fn cookie_value<'a>(pair: &'a [u8], name: &str) -> Option<&'a [u8]> {
    pair.strip_prefix(name.as_bytes())?.strip_prefix(b"=")
}

const FROM_THE_GATE: &[&str] = &[
    "x-forwarded-",
    "cf-",
    "x-auth-",
    "x-authentik-",
    "x-webauth-",
    "x-pomerium-",
    "x-vouch-",
    "x-goog-iap-",
    "x-goog-authenticated-",
    "x-ms-client-",
    "x-ms-token-",
    "remote-",
    "tailscale-",
    "x-amzn-oidc-",
    "x-remote-",
    "x-token-",
];

fn set_on_the_way(name: &str, pass_authorization: bool) -> bool {
    FROM_THE_GATE.iter().any(|start| name.starts_with(start))
        || matches!(name, "forwarded" | "x-real-ip" | "x-user" | "x-email" | "keep-alive" | "proxy-authorization")
        || (name == "authorization" && !pass_authorization)
}

pub fn from_another_site(headers: &HeaderMap, own: &str) -> bool {
    let of = |name: &str| headers.get(name).map(HeaderValue::as_bytes);
    let site = of("sec-fetch-site");
    let foreign_origin = of("origin").is_some_and(|o| o != own.as_bytes() && !(o == b"null" && site == Some(b"same-origin")));
    let elsewhere = matches!(site, Some(b"same-site" | b"cross-site"));
    let framed = matches!(of("sec-fetch-dest"), Some(b"iframe" | b"frame" | b"embed" | b"object" | b"fencedframe"));
    foreign_origin || (elsewhere && (framed || of("sec-fetch-mode") != Some(b"navigate")))
}

pub fn in_a_frame(headers: &HeaderMap) -> bool {
    headers.get("sec-fetch-dest").is_some_and(|d| d.as_bytes() == b"iframe") && headers.get("sec-fetch-mode").is_some_and(|m| m.as_bytes() == b"navigate")
}

pub fn framed_by(headers: &HeaderMap, crew: &str) -> bool {
    in_a_frame(headers)
        && headers.get(header::REFERER).and_then(|r| r.to_str().ok()).and_then(|r| r.strip_prefix(crew)).is_some_and(|rest| rest.starts_with('/'))
}

const INSPECTABLE: usize = 8 * 1024 * 1024;

pub fn ask_for_plain_html(headers: &mut HeaderMap) {
    for name in [header::ACCEPT_ENCODING, header::IF_NONE_MATCH, header::IF_MODIFIED_SINCE] {
        headers.remove(name);
    }
}

fn with_script(html: &[u8], tag: &str) -> Vec<u8> {
    let lower = html.to_ascii_lowercase();
    let after = |open: &[u8]| {
        let start = lower.windows(open.len() + 1).position(|w| w.starts_with(open) && (w[open.len()] == b'>' || w[open.len()].is_ascii_whitespace()))?;
        lower[start..].iter().position(|b| *b == b'>').map(|end| start + end + 1)
    };
    let at = after(b"<head").or_else(|| after(b"<html")).or_else(|| after(b"<!doctype")).unwrap_or(0);
    [&html[..at], tag.as_bytes(), &html[at..]].concat()
}

fn let_crew_frame(headers: &mut HeaderMap, crew: &str) -> Result<()> {
    headers.remove(header::X_FRAME_OPTIONS);
    let kept: Vec<String> = headers
        .get_all(header::CONTENT_SECURITY_POLICY)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .map(|policy| policy.split(';').filter(|d| !d.trim().to_ascii_lowercase().starts_with("frame-ancestors")).collect::<Vec<_>>().join(";"))
        .filter(|policy| !policy.trim().is_empty())
        .collect();
    headers.remove(header::CONTENT_SECURITY_POLICY);
    for policy in kept {
        headers.append(header::CONTENT_SECURITY_POLICY, HeaderValue::from_str(&policy)?);
    }
    headers.append(header::CONTENT_SECURITY_POLICY, HeaderValue::from_str(&format!("frame-ancestors 'self' {crew}"))?);
    Ok(())
}

pub async fn inspectable(mut res: Response, crew: &str, script: &str) -> Result<Response> {
    let_crew_frame(res.headers_mut(), crew)?;
    let html = res.headers().get(header::CONTENT_TYPE).is_some_and(|t| t.as_bytes().starts_with(b"text/html"));
    if !html || res.headers().contains_key(header::CONTENT_ENCODING) {
        return Ok(res);
    }
    let (mut parts, body) = res.into_parts();
    let page = axum::body::to_bytes(body, INSPECTABLE).await?;
    let tag = format!(r#"<script src="{script}" data-crew="{crew}"></script>"#);
    parts.headers.remove(header::CONTENT_LENGTH);
    parts.headers.remove(header::ETAG);
    parts.headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    Ok(Response::from_parts(parts, Body::from(with_script(&page, &tag))))
}

pub async fn connect(port: u16) -> Result<TcpStream> {
    match TcpStream::connect((Ipv4Addr::LOCALHOST, port)).await {
        Ok(s) => Ok(s),
        Err(_) => Ok(TcpStream::connect((Ipv6Addr::LOCALHOST, port)).await?),
    }
}

pub async fn forward(mut req: Request, names: &Names, port: u16, path: &str, pass_authorization: bool, cut: broadcast::Receiver<u16>) -> Result<Response> {
    let tunnel_cut = cut.resubscribe();
    let until = closed(cut, port);
    let io = TokioIo::new(connect(port).await?);
    let (mut sender, conn) = hyper::client::conn::http1::handshake::<_, Body>(io).await?;
    tokio::spawn(async move {
        tokio::select! { biased; _ = until => {}, _ = conn.with_upgrades() => {} }
    });

    let upgrading = req.headers().contains_key(header::UPGRADE);
    let browser = upgrading.then(|| hyper::upgrade::on(&mut req));
    let public = names.origin(port);
    let local = format!("http://localhost:{port}");
    let (mut parts, body) = req.into_parts();
    parts.uri = path.parse::<Uri>()?;
    parts.version = Version::HTTP_11;
    request_headers(&mut parts.headers, names.cookie(), &public, &local, upgrading, pass_authorization)?;
    let mut res = sender.send_request(Request::from_parts(parts, body)).await?;

    if res.status() == StatusCode::SWITCHING_PROTOCOLS {
        let server = hyper::upgrade::on(&mut res);
        if let Some(browser) = browser {
            tokio::spawn(async move {
                if let (Ok(a), Ok(b)) = tokio::join!(browser, server) {
                    let (mut a, mut b) = (TokioIo::new(a), TokioIo::new(b));
                    tokio::select! { _ = tokio::io::copy_bidirectional(&mut a, &mut b) => {}, _ = closed(tunnel_cut, port) => {} }
                }
            });
        }
    } else {
        for name in [header::CONNECTION, header::TRANSFER_ENCODING, HeaderName::from_static("keep-alive")] {
            res.headers_mut().remove(name);
        }
    }
    let to = res.headers().get(header::LOCATION).and_then(|l| l.to_str().ok()).and_then(|l| {
        [local, format!("http://127.0.0.1:{port}")]
            .iter()
            .find_map(|o| l.strip_prefix(o.as_str()).filter(|r| r.is_empty() || r.starts_with(['/', '?', '#'])).map(|r| format!("{public}{r}")))
    });
    if let Some(to) = to {
        res.headers_mut().insert(header::LOCATION, HeaderValue::from_str(&to)?);
    }
    Ok(res.map(Body::new))
}

async fn closed(mut cut: broadcast::Receiver<u16>, port: u16) {
    loop {
        match cut.recv().await {
            Ok(p) if p != port => {}
            _ => return,
        }
    }
}

fn request_headers(headers: &mut HeaderMap, cookie: &str, public: &str, local: &str, upgrading: bool, pass_authorization: bool) -> Result<()> {
    let drop: Vec<HeaderName> = headers.keys().filter(|k| set_on_the_way(k.as_str(), pass_authorization)).cloned().collect();
    for name in drop {
        headers.remove(name);
    }
    if !upgrading {
        headers.remove(header::CONNECTION);
    }
    headers.insert(header::HOST, HeaderValue::from_str(local.trim_start_matches("http://"))?);
    if headers.get(header::ORIGIN).is_some_and(|o| o.as_bytes() == public.as_bytes()) {
        headers.insert(header::ORIGIN, HeaderValue::from_str(local)?);
    }
    if let Some(rest) = headers.get(header::REFERER).and_then(|r| r.to_str().ok()).and_then(|r| r.strip_prefix(public)).map(str::to_string) {
        headers.insert(header::REFERER, HeaderValue::from_str(&format!("{local}{rest}"))?);
    }
    let kept: Vec<&[u8]> = cookie_pairs(headers).filter(|c| !c.is_empty() && cookie_value(c, cookie).is_none()).collect();
    let kept = kept.join(&b"; "[..]);
    headers.remove(header::COOKIE);
    if !kept.is_empty() {
        headers.insert(header::COOKIE, HeaderValue::from_bytes(&kept)?);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_dev_server_sees_localhost_and_never_the_cookie() {
        let mut h = HeaderMap::new();
        for (k, v) in [
            ("host", "crew-5173.example.com"),
            ("origin", "https://crew-5173.example.com"),
            ("x-forwarded-host", "crew-5173.example.com"),
            ("cookie", "a=1; __Host-crew-preview=secret; b=2"),
        ] {
            h.insert(HeaderName::from_static(k), HeaderValue::from_static(v));
        }
        request_headers(&mut h, "__Host-crew-preview", "https://crew-5173.example.com", "http://localhost:5173", false, false).unwrap();
        assert_eq!(
            (&h["host"], &h["origin"], &h["cookie"]),
            (&HeaderValue::from_static("localhost:5173"), &HeaderValue::from_static("http://localhost:5173"), &HeaderValue::from_static("a=1; b=2"))
        );
        assert!(!h.contains_key("x-forwarded-host"));
        h.insert(header::ORIGIN, HeaderValue::from_static("https://evil.example.com"));
        request_headers(&mut h, "x", "https://crew-5173.example.com", "http://localhost:5173", false, false).unwrap();
        assert_eq!(h["origin"], "https://evil.example.com");
    }

    fn headers(pairs: &[(&'static str, &'static str)]) -> HeaderMap {
        pairs.iter().map(|(k, v)| (HeaderName::from_static(k), HeaderValue::from_static(v))).collect()
    }

    #[test]
    fn what_the_sign_in_gate_added_stays_out() {
        let sent = [
            ("authorization", "Basic c2VjcmV0"),
            ("x-auth-request-email", "me@example.com"),
            ("x-auth-request-access-token", "t"),
            ("remote-user", "me"),
            ("tailscale-user-login", "me@example.com"),
            ("x-amzn-oidc-data", "t"),
            ("x-remote-user", "me"),
            ("x-token-email", "me@example.com"),
            ("x-user", "me"),
            ("x-email", "me@example.com"),
            ("x-app", "1"),
            ("x-user-id", "7"),
        ];
        let mut h = headers(&sent);
        request_headers(&mut h, "x", "https://crew-5173.example.com", "http://localhost:5173", false, false).unwrap();
        let mut left: Vec<&str> = h.keys().map(HeaderName::as_str).collect();
        left.sort_unstable();
        assert_eq!(left, ["host", "x-app", "x-user-id"]);
        let mut h = headers(&sent);
        request_headers(&mut h, "x", "https://crew-5173.example.com", "http://localhost:5173", false, true).unwrap();
        assert!(h.contains_key("authorization") && !h.contains_key("x-auth-request-email"));
    }

    #[test]
    fn a_cookie_in_any_encoding_leaves_the_others_readable() {
        let mut h = HeaderMap::new();
        h.insert(header::COOKIE, HeaderValue::from_bytes("name=José; crew-preview=token".as_bytes()).unwrap());
        assert_eq!(cookie_pairs(&h).find_map(|c| cookie_value(c, "crew-preview")), Some(&b"token"[..]));
        request_headers(&mut h, "crew-preview", "http://crew-5173.example.com", "http://localhost:5173", false, false).unwrap();
        assert_eq!(h["cookie"].as_bytes(), "name=José".as_bytes());
    }

    #[test]
    fn the_inspector_goes_first_in_the_head() {
        let put = |html: &str| String::from_utf8(with_script(html.as_bytes(), "<s>")).unwrap();
        assert_eq!(put("<!doctype html><HTML><head lang=en><title>t"), "<!doctype html><HTML><head lang=en><s><title>t");
        assert_eq!(put("<html><header>"), "<html><s><header>");
        assert_eq!(put("hi"), "<s>hi");
    }

    #[test]
    fn only_crew_may_frame_a_tunnel() {
        let from = |referer| headers(&[("sec-fetch-dest", "iframe"), ("sec-fetch-mode", "navigate"), ("referer", referer)]);
        assert!(framed_by(&from("https://crew.example.com/"), "https://crew.example.com"));
        assert!(!framed_by(&from("https://crew.example.com.evil.test/"), "https://crew.example.com"));
        assert!(!framed_by(&from("https://crew-3000.example.com/"), "https://crew.example.com"));
    }

    #[test]
    fn only_a_tunnels_own_pages_and_plain_visits_come_in() {
        let own = "https://crew-5173.example.com";
        let foreign = |pairs| from_another_site(&headers(pairs), own);
        for mine in [
            &[][..],
            &[("origin", "https://crew-5173.example.com")],
            &[("origin", "https://crew-5173.example.com"), ("sec-fetch-site", "same-origin"), ("sec-fetch-mode", "cors")],
            &[("sec-fetch-site", "same-site"), ("sec-fetch-mode", "navigate"), ("sec-fetch-dest", "document")],
            &[("sec-fetch-site", "none"), ("sec-fetch-mode", "navigate")],
            &[("sec-fetch-site", "same-origin"), ("sec-fetch-mode", "navigate"), ("sec-fetch-dest", "iframe")],
            &[("origin", "null"), ("sec-fetch-site", "same-origin"), ("sec-fetch-mode", "navigate")],
        ] {
            assert!(!foreign(mine), "{mine:?}");
        }
        for theirs in [
            &[("origin", "https://crew-3000.example.com")][..],
            &[("origin", "null")],
            &[("origin", "null"), ("sec-fetch-site", "cross-site"), ("sec-fetch-mode", "navigate")],
            &[("sec-fetch-site", "same-site"), ("sec-fetch-mode", "no-cors")],
            &[("sec-fetch-site", "cross-site")],
            &[("sec-fetch-site", "same-site"), ("sec-fetch-mode", "navigate"), ("sec-fetch-dest", "iframe")],
        ] {
            assert!(foreign(theirs), "{theirs:?}");
        }
    }
}
