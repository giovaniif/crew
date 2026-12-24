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

pub fn cookie_pairs(headers: &HeaderMap) -> impl Iterator<Item = &str> {
    headers.get_all(header::COOKIE).iter().filter_map(|v| v.to_str().ok()).flat_map(|v| v.split(';')).map(str::trim)
}

pub async fn connect(port: u16) -> Result<TcpStream> {
    match TcpStream::connect((Ipv4Addr::LOCALHOST, port)).await {
        Ok(s) => Ok(s),
        Err(_) => Ok(TcpStream::connect((Ipv6Addr::LOCALHOST, port)).await?),
    }
}

pub async fn forward(mut req: Request, names: &Names, port: u16, path: &str, cut: broadcast::Receiver<u16>) -> Result<Response> {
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
    request_headers(&mut parts.headers, names.cookie(), &public, &local, upgrading)?;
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

fn request_headers(headers: &mut HeaderMap, cookie: &str, public: &str, local: &str, upgrading: bool) -> Result<()> {
    let drop: Vec<HeaderName> = headers
        .keys()
        .filter(|k| k.as_str().starts_with("x-forwarded-") || k.as_str().starts_with("cf-") || matches!(k.as_str(), "forwarded" | "x-real-ip" | "keep-alive"))
        .cloned()
        .collect();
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
    let kept: Vec<&str> = cookie_pairs(headers).filter(|c| c.split_once('=').is_none_or(|(k, _)| k != cookie)).collect();
    let kept = kept.join("; ");
    headers.remove(header::COOKIE);
    if !kept.is_empty() {
        headers.insert(header::COOKIE, HeaderValue::from_str(&kept)?);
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
        request_headers(&mut h, "__Host-crew-preview", "https://crew-5173.example.com", "http://localhost:5173", false).unwrap();
        assert_eq!(
            (&h["host"], &h["origin"], &h["cookie"]),
            (&HeaderValue::from_static("localhost:5173"), &HeaderValue::from_static("http://localhost:5173"), &HeaderValue::from_static("a=1; b=2"))
        );
        assert!(!h.contains_key("x-forwarded-host"));
        h.insert(header::ORIGIN, HeaderValue::from_static("https://evil.example.com"));
        request_headers(&mut h, "x", "https://crew-5173.example.com", "http://localhost:5173", false).unwrap();
        assert_eq!(h["origin"], "https://evil.example.com");
    }
}
