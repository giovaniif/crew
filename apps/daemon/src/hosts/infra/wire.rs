use std::io;
use std::pin::Pin;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::task::{Context as Cx, Poll};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use anyhow::{bail, ensure, Context, Result};
use futures_util::{SinkExt, StreamExt};
use serde_json::Value;
use tokio::io::{AsyncRead, AsyncWrite, ReadBuf};
use tokio::net::TcpStream;
use tokio::time::{Interval, MissedTickBehavior};
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::protocol::WebSocketConfig;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{client_async_tls_with_config, MaybeTlsStream, WebSocketStream};

use crate::hosts::domain::address::packed;
use crate::hosts::domain::pulse::{Beat, Pulse};
use crate::platform::packed::Unpacker;

pub const TIMED_OUT: &str = "timed out";
pub const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const TICK: Duration = Duration::from_secs(1);
const WRITE_TIMEOUT: Duration = Duration::from_secs(10);
const SLOWEST_BYTES_PER_SEC: u64 = 16 * 1024;

struct Counted {
    socket: TcpStream,
    read: Arc<AtomicU64>,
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

fn wall() -> Duration {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default()
}

impl Wire {
    pub async fn open(url: &str, yard: Option<&str>, limit: usize) -> Result<Wire> {
        tokio::time::timeout(CONNECT_TIMEOUT, async {
            let mut wire = Wire::dial(url, limit).await?;
            if let Some(yard) = yard {
                wire.check(yard).await?;
            }
            Ok(wire)
        })
        .await
        .context(TIMED_OUT)?
    }

    async fn dial(url: &str, limit: usize) -> Result<Wire> {
        crate::platform::tls::crypto();
        let request = packed(url).into_client_request()?;
        let uri = request.uri();
        let host = uri.host().context("the address needs a host")?.trim_matches(['[', ']']).to_string();
        let port = uri.port_u16().unwrap_or(if uri.scheme_str() == Some("wss") { 443 } else { 80 });
        let socket = TcpStream::connect((host.as_str(), port)).await?;
        socket.set_nodelay(true)?;
        let read = Arc::new(AtomicU64::new(0));
        let config = WebSocketConfig { max_message_size: Some(limit), max_frame_size: Some(limit), ..Default::default() };
        let (ws, _) = client_async_tls_with_config(request, Counted { socket, read: read.clone() }, Some(config), None).await?;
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
