use std::fs::{File, OpenOptions, TryLockError};
use std::io::ErrorKind;
use std::net::SocketAddr;
use std::path::Path;
use std::time::{Duration, Instant};

use anyhow::{Context, Result};
use tokio::net::{TcpListener, TcpSocket};

const BACKLOG: u32 = 1024;
const RETRY: Duration = Duration::from_millis(100);

pub struct Claim {
    sockets: Vec<TcpSocket>,
    lock: Option<File>,
}

impl Claim {
    pub async fn take(data: &Path, addresses: &[SocketAddr], patience: Duration) -> Result<Claim> {
        let started = Instant::now();
        loop {
            match Claim::attempt(data, addresses) {
                Ok(claim) => return Ok(claim),
                Err(why) if started.elapsed() >= patience => return Err(why),
                Err(_) => tokio::time::sleep(RETRY).await,
            }
        }
    }

    fn attempt(data: &Path, addresses: &[SocketAddr]) -> Result<Claim> {
        let sockets = addresses.iter().map(|a| reserve(*a).with_context(|| format!("cannot listen on {a}"))).collect::<Result<_>>()?;
        Ok(Claim { sockets, lock: lock(data)? })
    }

    pub fn listen(self) -> Result<(Vec<TcpListener>, Option<File>)> {
        let listeners = self.sockets.into_iter().map(|s| s.listen(BACKLOG)).collect::<std::io::Result<_>>()?;
        Ok((listeners, self.lock))
    }
}

fn reserve(address: SocketAddr) -> std::io::Result<TcpSocket> {
    let socket = if address.is_ipv4() { TcpSocket::new_v4() } else { TcpSocket::new_v6() }?;
    socket.set_reuseaddr(true)?;
    socket.bind(address)?;
    Ok(socket)
}

fn lock(data: &Path) -> Result<Option<File>> {
    std::fs::create_dir_all(data).with_context(|| format!("could not create {}", data.display()))?;
    let path = data.join("yardd.lock");
    let file = OpenOptions::new().create(true).truncate(false).write(true).open(&path).with_context(|| format!("could not open {}", path.display()))?;
    match file.try_lock() {
        Ok(()) => Ok(Some(file)),
        Err(TryLockError::WouldBlock) => anyhow::bail!("another yardd is already running on {}", data.display()),
        Err(TryLockError::Error(e)) if e.kind() == ErrorKind::Unsupported => {
            eprintln!("yardd: this disk has no file locks, so nothing stops a second yardd on {}", data.display());
            Ok(None)
        }
        Err(TryLockError::Error(e)) => Err(e).with_context(|| format!("could not lock {}", path.display())),
    }
}
