use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use anyhow::{bail, ensure, Context, Result};
use axum::http::HeaderMap;
use serde_json::{json, Value};
use tokio::sync::broadcast;

use crate::platform::keys::random_key;
use crate::platform::web_origins::allowed_origins;
use crate::previews::domain::address::{escape, local_path, Names};
use crate::previews::infra::proxy::cookie_pairs;

pub const OPEN: &str = "/__crew/open";

const KEY_FOR: Duration = Duration::from_secs(60);

pub const COOKIE_FOR: Duration = Duration::from_secs(7 * 24 * 3600);

struct Pass {
    port: u16,
    until: Instant,
}

#[derive(Default)]
struct Doors {
    keys: HashMap<String, Pass>,
    cookies: HashMap<String, Pass>,
    closed: BTreeSet<u16>,
}

pub struct Previews {
    pub(in crate::previews) names: Option<Names>,
    pub(in crate::previews) page: Option<String>,
    pub(in crate::previews) own: [u16; 2],
    doors: Mutex<Doors>,
    pub(in crate::previews) found: Mutex<BTreeMap<u16, Vec<String>>>,
    pub(in crate::previews) cut: broadcast::Sender<u16>,
}

impl Previews {
    pub fn new(port: u16) -> Previews {
        let names = std::env::var("YARD_PREVIEW_URL")
            .ok()
            .filter(|t| !t.trim().is_empty())
            .and_then(|t| Names::parse(&t).map_err(|e| eprintln!("yardd: YARD_PREVIEW_URL ignored: {e:#}")).ok());
        let own_port = std::env::var("YARD_PREVIEW_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(port.wrapping_add(1));
        let page = allowed_origins().into_iter().next();
        if names.is_some() && page.is_none() {
            eprintln!("yardd: YARD_PREVIEW_URL needs YARD_ALLOW_ORIGIN, the page that lets visitors in; previews are off");
        }
        let names = names.filter(|_| page.is_some());
        Previews { names, page, own: [port, own_port], doors: Default::default(), found: Default::default(), cut: broadcast::channel(16).0 }
    }

    pub fn view(&self) -> Value {
        let Some(names) = &self.names else { return Value::Null };
        let found = self.found.lock().unwrap().clone();
        let now = Instant::now();
        let (open, closed) = {
            let doors = self.doors.lock().unwrap();
            let open: BTreeSet<u16> = doors.cookies.values().filter(|p| p.until > now).map(|p| p.port).collect();
            (open, doors.closed.clone())
        };
        let ports: BTreeSet<u16> = found.keys().chain(&open).chain(&closed).copied().collect();
        json!({
            "url": names.template(),
            "ports": ports.iter().map(|port| json!({
                "port": port,
                "sessions": found.get(port).cloned().unwrap_or_default(),
                "running": found.contains_key(port),
                "open": open.contains(port),
                "closed": closed.contains(port),
            })).collect::<Vec<_>>(),
        })
    }

    pub(in crate::previews) fn allowed(&self, port: u16) -> bool {
        port >= 1024 && !self.own.contains(&port)
    }
    pub fn open(&self, port: u16, path: &str, reopen: bool) -> Result<String> {
        let names = self.names.as_ref().context("This Crew has no address for dev servers. Set YARD_PREVIEW_URL")?;
        if !self.allowed(port) {
            bail!("Port {port} cannot be opened from here");
        }
        let key = random_key();
        {
            let mut doors = self.doors.lock().unwrap();
            if reopen {
                doors.closed.remove(&port);
            }
            ensure!(!doors.closed.contains(&port), "Port {port} is closed");
            put(&mut doors.keys, key.clone(), port, KEY_FOR);
        }
        let to = escape(local_path(path));
        Ok(format!("{}{OPEN}?key={key}&to={to}", names.origin(port)))
    }
    pub fn close(&self, port: u16) {
        let mut doors = self.doors.lock().unwrap();
        doors.closed.insert(port);
        doors.keys.retain(|_, p| p.port != port);
        doors.cookies.retain(|_, p| p.port != port);
        let _ = self.cut.send(port);
    }

    pub(in crate::previews) fn signed_in(&self, headers: &HeaderMap, name: &str, port: u16) -> bool {
        let cookies = &self.doors.lock().unwrap().cookies;
        cookie_pairs(headers)
            .any(|c| c.split_once('=').is_some_and(|(k, v)| k == name && cookies.get(v).is_some_and(|p| p.port == port && p.until > Instant::now())))
    }
}

impl Previews {
    pub(in crate::previews) fn use_key(&self, key: &str, port: u16) -> Option<String> {
        let mut doors = self.doors.lock().unwrap();
        let pass = doors.keys.remove(key)?;
        if pass.port != port || pass.until <= Instant::now() {
            return None;
        }
        let token = random_key();
        put(&mut doors.cookies, token.clone(), port, COOKIE_FOR);
        Some(token)
    }
}

fn put(map: &mut HashMap<String, Pass>, key: String, port: u16, lasts: Duration) {
    let now = Instant::now();
    map.retain(|_, p| p.until > now);
    map.insert(key, Pass { port, until: now + lasts });
}
