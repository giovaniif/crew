use std::collections::HashMap;
use std::path::Path;
use std::time::Duration;

use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::previews::domain::socket::listener;
use crate::previews::infra::proxy::connect;

pub struct Listening {
    pub port: u16,
    pub inode: u64,
    pub sessions: Vec<String>,
}
pub async fn speaks_http(port: u16) -> bool {
    let asked = async {
        let mut s = connect(port).await?;
        s.write_all(format!("HEAD / HTTP/1.1\r\nHost: localhost:{port}\r\nConnection: close\r\n\r\n").as_bytes()).await?;
        let mut head = [0u8; 12];
        s.read_exact(&mut head).await?;
        anyhow::Ok(head.starts_with(b"HTTP/1.") && &head[9..] != b"400")
    };
    tokio::time::timeout(Duration::from_secs(5), asked).await.map_or(true, |r| r.unwrap_or(false))
}
pub struct Owners {
    pub folders: Vec<(String, String)>,
    pub processes: HashMap<u32, Vec<String>>,
    pub engines: Vec<u32>,
}

pub fn sockets(allowed: impl Fn(u16) -> bool) -> HashMap<u64, u16> {
    let mut sockets: HashMap<u64, u16> = HashMap::new();
    for table in ["/proc/net/tcp", "/proc/net/tcp6"] {
        sockets.extend(std::fs::read_to_string(table).unwrap_or_default().lines().skip(1).filter_map(listener));
    }
    sockets.retain(|_, port| allowed(*port));
    sockets
}

pub fn listening(sockets: &HashMap<u64, u16>, owners: &Owners) -> Vec<Listening> {
    let mut out = Vec::new();
    for entry in std::fs::read_dir("/proc").into_iter().flatten().flatten() {
        let Some(pid) = entry.file_name().to_str().and_then(|n| n.parse::<u32>().ok()).filter(|p| !owners.engines.contains(p)) else { continue };
        let Ok(fds) = std::fs::read_dir(entry.path().join("fd")) else { continue };
        let mine: Vec<(u64, u16)> = fds
            .flatten()
            .filter_map(|fd| std::fs::read_link(fd.path()).ok())
            .filter_map(|to| to.to_str()?.strip_prefix("socket:[")?.strip_suffix(']')?.parse::<u64>().ok())
            .filter_map(|inode| sockets.get(&inode).map(|port| (inode, *port)))
            .collect();
        if mine.is_empty() {
            continue;
        }
        let sessions = owners.processes.get(&pid).cloned().unwrap_or_else(|| {
            let cwd = std::fs::read_link(entry.path().join("cwd")).unwrap_or_default();
            owners
                .folders
                .iter()
                .filter(|(_, folder)| Path::new(folder).components().count() > 1 && cwd.starts_with(folder))
                .map(|(sid, _)| sid.clone())
                .collect()
        });
        if !sessions.is_empty() {
            out.extend(mine.into_iter().map(|(inode, port)| Listening { port, inode, sessions: sessions.clone() }));
        }
    }
    out
}
