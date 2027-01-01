use std::future::Future;
use std::io;
use std::os::fd::OwnedFd;
use std::pin::Pin;
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::task::{Context as Cx, Poll};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use anyhow::{bail, ensure, Context, Result};
use futures_util::{Sink, SinkExt, Stream, StreamExt};
use serde_json::Value;
use tokio::io::{AsyncRead, AsyncWrite, ReadBuf};
use tokio::net::{TcpStream, UnixStream};
use tokio::process::{Child, Command};
use tokio::time::{Interval, MissedTickBehavior};
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::handshake::client::Request;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::protocol::WebSocketConfig;
use tokio_tungstenite::tungstenite::{Error as WsError, Message};
use tokio_tungstenite::{client_async_tls_with_config, MaybeTlsStream, WebSocketStream};

use crate::hosts::domain::address::{computer_screen, packed};
use crate::hosts::domain::proxy::Proxy;
use crate::hosts::domain::pulse::{Beat, Pulse};
use crate::platform::packed::Unpacker;
use crate::platform::web_origins::APP_ORIGIN;

pub const TIMED_OUT: &str = "timed out";
pub const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const TICK: Duration = Duration::from_secs(1);
const WRITE_TIMEOUT: Duration = Duration::from_secs(10);
const SLOWEST_BYTES_PER_SEC: u64 = 16 * 1024;

const HEAD_START: Duration = Duration::from_millis(250);

trait Socket: AsyncRead + AsyncWrite + Send + Unpin {}
impl Socket for TcpStream {}
impl Socket for UnixStream {}

struct Counted {
    socket: Box<dyn Socket>,
    read: Arc<AtomicU64>,
    _proxy: Option<Child>,
}

impl AsyncRead for Counted {
    fn poll_read(mut self: Pin<&mut Self>, cx: &mut Cx<'_>, buf: &mut ReadBuf<'_>) -> Poll<io::Result<()>> {
        let before = buf.filled().len();
        let polled = Pin::new(&mut self.socket).poll_read(cx, buf);
        self.read.fetch_add((buf.filled().len() - before) as u64, Ordering::Relaxed);
        polled
    }
}

impl AsyncWrite for Counted {
    fn poll_write(mut self: Pin<&mut Self>, cx: &mut Cx<'_>, buf: &[u8]) -> Poll<io::Result<usize>> {
        Pin::new(&mut self.socket).poll_write(cx, buf)
    }
    fn poll_flush(mut self: Pin<&mut Self>, cx: &mut Cx<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.socket).poll_flush(cx)
    }
    fn poll_shutdown(mut self: Pin<&mut Self>, cx: &mut Cx<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.socket).poll_shutdown(cx)
    }
}

pub enum Heard {
    Text(String),
    RoundTrip(Duration),
}

pub struct Wire {
    ws: WebSocketStream<MaybeTlsStream<Counted>>,
    first: Option<String>,
    unpacker: Unpacker,
    read: Arc<AtomicU64>,
    started: Instant,
    pulse: Pulse,
    tick: Interval,
    silent: bool,
}

fn through(command: &str) -> Result<(UnixStream, Child)> {
    let (near, far) = std::os::unix::net::UnixStream::pair()?;
    near.set_nonblocking(true)?;
    let shell = std::env::var("SHELL").ok().filter(|s| !s.is_empty()).unwrap_or_else(|| "/bin/sh".into());
    let child = Command::new(shell)
        .args(["-c", &format!("exec {command}")])
        .stdin(OwnedFd::from(far.try_clone()?))
        .stdout(OwnedFd::from(far))
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .context("could not run the SSH proxy")?;
    Ok((UnixStream::from_std(near)?, child))
}

async fn first_to_open<T>(straight: impl Future<Output = Result<T>>, proxied: impl Future<Output = Result<T>>) -> Result<T> {
    tokio::pin!(straight, proxied);
    match tokio::time::timeout(HEAD_START, &mut straight).await {
        Ok(Ok(opened)) => return Ok(opened),
        Ok(Err(why)) => return proxied.await.map_err(|_| why),
        Err(_) => {}
    }
    tokio::select! {
        opened = &mut straight => match opened {
            Ok(opened) => Ok(opened),
            Err(why) => proxied.await.map_err(|_| why),
        },
        opened = &mut proxied => match opened {
            Ok(opened) => Ok(opened),
            Err(_) => straight.await,
        },
    }
}

fn wall() -> Duration {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default()
}

type Link = WebSocketStream<MaybeTlsStream<Counted>>;

async fn link(request: Request, proxy: Option<&Proxy>, limit: usize) -> Result<(Link, Arc<AtomicU64>)> {
    crate::platform::tls::crypto();
    let uri = request.uri();
    let host = uri.host().context("the address needs a host")?.trim_matches(['[', ']']).to_string();
    let port = uri.port_u16().unwrap_or(if uri.scheme_str() == Some("wss") { 443 } else { 80 });
    let read = Arc::new(AtomicU64::new(0));
    let counted = match proxy {
        Some(proxy) => {
            let command = proxy.command_for(&host, port).context("the SSH proxy cannot reach this address")?;
            let (socket, child) = through(&command)?;
            Counted { socket: Box::new(socket), read: read.clone(), _proxy: Some(child) }
        }
        None => {
            let socket = TcpStream::connect((host.as_str(), port)).await?;
            socket.set_nodelay(true)?;
            Counted { socket: Box::new(socket), read: read.clone(), _proxy: None }
        }
    };
    let config = WebSocketConfig { max_message_size: Some(limit), max_frame_size: Some(limit), ..Default::default() };
    let (ws, _) = client_async_tls_with_config(request, counted, Some(config), None).await?;
    Ok((ws, read))
}

pub trait Screen: Stream<Item = Result<Message, WsError>> + Sink<Message, Error = WsError> + Send + Unpin {}
impl<T: Stream<Item = Result<Message, WsError>> + Sink<Message, Error = WsError> + Send + Unpin> Screen for T {}

pub async fn open_screen(url: &str, yard: Option<&str>, proxy: Option<&Proxy>, control: bool, limit: usize) -> Result<impl Screen> {
    let straight = Box::pin(screen_at(url, yard, None, control, limit));
    let opened = async {
        match proxy {
            Some(_) => first_to_open(straight, Box::pin(screen_at(url, yard, proxy, control, limit))).await,
            None => straight.await,
        }
    };
    tokio::time::timeout(CONNECT_TIMEOUT, opened).await.context(TIMED_OUT)?
}

async fn screen_at(url: &str, yard: Option<&str>, proxy: Option<&Proxy>, control: bool, limit: usize) -> Result<Link> {
    if yard.is_some() {
        Wire::reach(url, yard, proxy, limit).await?;
    }
    let mut request = computer_screen(url, control)?.into_client_request()?;
    request.headers_mut().insert("origin", HeaderValue::from_static(APP_ORIGIN));
    Ok(link(request, proxy, limit).await?.0)
}

impl Wire {
    pub async fn open(url: &str, yard: Option<&str>, proxy: Option<&Proxy>, limit: usize) -> Result<Wire> {
        let straight = Box::pin(Wire::reach(url, yard, None, limit));
        let opened = async {
            match proxy {
                Some(_) => first_to_open(straight, Box::pin(Wire::reach(url, yard, proxy, limit))).await,
                None => straight.await,
            }
        };
        tokio::time::timeout(CONNECT_TIMEOUT, opened).await.context(TIMED_OUT)?
    }

    async fn reach(url: &str, yard: Option<&str>, proxy: Option<&Proxy>, limit: usize) -> Result<Wire> {
        let mut wire = Wire::dial(url, proxy, limit).await?;
        if let Some(yard) = yard {
            wire.check(yard).await?;
        }
        Ok(wire)
    }

    async fn dial(url: &str, proxy: Option<&Proxy>, limit: usize) -> Result<Wire> {
        let (ws, read) = link(packed(url).into_client_request()?, proxy, limit).await?;
        let mut tick = tokio::time::interval(TICK);
        tick.set_missed_tick_behavior(MissedTickBehavior::Delay);
        Ok(Wire { ws, first: None, unpacker: Unpacker::new(limit), read, started: Instant::now(), pulse: Pulse::new(wall()), tick, silent: false })
    }

    async fn check(&mut self, yard: &str) -> Result<()> {
        while let Some(heard) = self.recv().await {
            let Heard::Text(text) = heard else { continue };
            let snapshot: Value = serde_json::from_str(&text)?;
            ensure!(snapshot["op"] == "snapshot" && snapshot["yard"] == yard, "another Crew answers at this address");
            self.first = Some(text);
            return Ok(());
        }
        bail!("the host closed the connection")
    }

    pub async fn recv(&mut self) -> Option<Heard> {
        if let Some(text) = self.first.take() {
            return Some(Heard::Text(text));
        }
        loop {
            tokio::select! {
                biased;
                incoming = self.ws.next() => match incoming? {
                    Ok(Message::Text(text)) => return Some(Heard::Text(text)),
                    Ok(Message::Binary(bytes)) => return self.unpacker.unpack(&bytes).ok().map(Heard::Text),
                    Ok(Message::Pong(sent)) => {
                        let Ok(sent) = <[u8; 8]>::try_from(sent.as_slice()) else { continue };
                        return Some(Heard::RoundTrip(self.started.elapsed().saturating_sub(Duration::from_micros(u64::from_be_bytes(sent)))));
                    }
                    Ok(Message::Close(_)) | Err(_) => return None,
                    Ok(_) => {}
                },
                _ = self.tick.tick() => match self.pulse.beat(self.started.elapsed(), wall(), self.read.load(Ordering::Relaxed)) {
                    Beat::Rest => {}
                    Beat::Dead => {
                        self.silent = true;
                        return None;
                    }
                    Beat::Ask => {
                        let now = self.started.elapsed().as_micros() as u64;
                        let ping = self.ws.send(Message::Ping(now.to_be_bytes().to_vec()));
                        if !matches!(tokio::time::timeout(WRITE_TIMEOUT, ping).await, Ok(Ok(()))) {
                            self.silent = true;
                            return None;
                        }
                    }
                },
            }
        }
    }

    pub fn silent(&self) -> bool {
        self.silent
    }

    pub async fn send(&mut self, msg: &Value) -> Result<()> {
        let text = msg.to_string();
        let limit = WRITE_TIMEOUT + Duration::from_secs(text.len() as u64 / SLOWEST_BYTES_PER_SEC);
        let sent = tokio::time::timeout(limit, self.ws.send(Message::Text(text))).await;
        self.silent |= sent.is_err();
        sent.context("the host stopped reading")??;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::future::{pending, ready};
    use std::sync::atomic::AtomicBool;

    #[test]
    fn opening_a_wire_takes_little_of_its_callers_stack() {
        let size = std::mem::size_of_val(&Wire::open("wss://box/ws", None, None, 1));
        assert!(size < 8 * 1024, "{size} bytes");
    }

    #[tokio::test]
    async fn a_straight_route_that_hangs_gives_way_to_the_proxy() {
        assert_eq!(first_to_open(pending(), ready(Ok("proxy"))).await.unwrap(), "proxy");
        assert_eq!(first_to_open(ready(Err(anyhow::anyhow!("refused"))), ready(Ok("proxy"))).await.unwrap(), "proxy");
    }

    #[tokio::test]
    async fn a_straight_route_that_answers_starts_no_proxy() {
        let started = AtomicBool::new(false);
        let proxy = async {
            started.store(true, Ordering::Relaxed);
            Ok("proxy")
        };
        assert_eq!(first_to_open(ready(Ok("straight")), proxy).await.unwrap(), "straight");
        assert!(!started.load(Ordering::Relaxed));
    }

    #[tokio::test]
    async fn a_broken_proxy_never_hides_the_straight_route() {
        let slow = async {
            tokio::time::sleep(HEAD_START * 4).await;
            Ok("straight")
        };
        assert_eq!(first_to_open(slow, ready(Err(anyhow::anyhow!("no proxy")))).await.unwrap(), "straight");
        let failed = first_to_open::<()>(ready(Err(anyhow::anyhow!("refused"))), ready(Err(anyhow::anyhow!("no proxy")))).await;
        assert_eq!(failed.unwrap_err().to_string(), "refused");
    }
}
