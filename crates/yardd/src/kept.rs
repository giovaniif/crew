//! yardd's side of the keeper (see `keeper`): finding or starting it, and the
//! small process handle every engine and terminal is spawned through.
//!
//! A process gives back its output as lines with the byte offset where each
//! ends (pipes) or as chunks with their offset (terminals), then its exit.
//! A reader that processes a line holds `Proc::processed` while it does: the
//! events it emits and the line's end offset are saved in one transaction
//! (`store::line`), and only then is the keeper told it may drop the line.
//! A yardd that restarts, or crashes, asks the keeper for what comes after
//! the saved offset: nothing is lost and nothing is handled twice.
//!
//! Without an outside keeper (it could not start, `YARD_KEEPER=off`, or it
//! speaks a protocol this yardd does not) the same keeper core runs inside
//! yardd: everything works as before, and children die with yardd.

use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};

use anyhow::{anyhow, bail, Context, Result};
use base64::Engine as _;
use serde_json::{json, Value};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    sync::{mpsc, oneshot},
};

use crate::{keeper, state::App};

/// The protocols this yardd speaks. A keeper with another one is left to
/// finish its processes and is replaced once it has none (`replace_later`).
const SUPPORTED: std::ops::RangeInclusive<u64> = 1..=keeper::PROTOCOL;

pub enum Out {
    /// A line without its newline, and the offset just after it.
    Line(String, u64),
    /// Terminal output and the offset of its first byte.
    Data(Vec<u8>, u64),
    /// The process exited, or the keeper went away with it.
    Exit,
}

struct Sink {
    lines: bool,
    /// Bytes of an unfinished line, which starts at `at`.
    pending: Vec<u8>,
    at: u64,
    tx: mpsc::UnboundedSender<Out>,
}

impl Sink {
    fn feed(&mut self, offset: u64, data: &[u8]) {
        let end = offset + data.len() as u64;
        let seen = self.at + self.pending.len() as u64;
        if end <= seen {
            return;
        }
        let data = if offset < seen { &data[(seen - offset) as usize..] } else { data };
        if offset > seen {
            // Output was dropped in between: a half line before it is garbage.
            eprintln!("yardd: {} bytes of a process's output were lost", offset - seen);
            self.pending.clear();
            self.at = offset;
        }
        if !self.lines {
            let _ = self.tx.send(Out::Data(data.to_vec(), offset.max(seen)));
            self.at = end;
            return;
        }
        self.pending.extend_from_slice(data);
        let mut start = 0;
        while let Some(nl) = self.pending[start..].iter().position(|b| *b == b'\n') {
            let line = &self.pending[start..start + nl];
            let line_end = self.at + (start + nl + 1) as u64;
            let _ = self.tx.send(Out::Line(String::from_utf8_lossy(line).into_owned(), line_end));
            start += nl + 1;
        }
        self.pending.drain(..start);
        self.at += start as u64;
    }
}

/// One connection to a keeper.
pub struct Keeper {
    tx: mpsc::UnboundedSender<String>,
    sinks: Mutex<HashMap<String, Sink>>,
    /// Spawn requests waiting for their id, with the sink for their output.
    spawning: Mutex<HashMap<u64, Sink>>,
    replies: Mutex<HashMap<u64, oneshot::Sender<Value>>>,
    next: AtomicU64,
    /// An outside keeper: its processes outlive this yardd.
    pub outside: bool,
    dead: AtomicBool,
    /// What its `hello` said: protocol, version, pid and its processes.
    pub hello: Mutex<Value>,
}

impl Keeper {
    fn new(tx: mpsc::UnboundedSender<String>, mut rx: mpsc::UnboundedReceiver<String>, outside: bool) -> Arc<Keeper> {
        let k = Arc::new(Keeper {
            tx,
            sinks: Mutex::new(HashMap::new()),
            spawning: Mutex::new(HashMap::new()),
            replies: Mutex::new(HashMap::new()),
            next: AtomicU64::new(1),
            outside,
            dead: AtomicBool::new(false),
            hello: Mutex::new(Value::Null),
        });
        let reader = Arc::downgrade(&k);
        tokio::spawn(async move {
            while let Some(line) = rx.recv().await {
                let Some(k) = reader.upgrade() else { return };
                let Ok(msg) = serde_json::from_str::<Value>(&line) else { continue };
                k.on_message(msg);
            }
            if let Some(k) = reader.upgrade() {
                k.lost();
            }
        });
        k
    }

    fn on_message(&self, msg: Value) {
        match msg["op"].as_str().unwrap_or("") {
            "out" => {
                let data = base64::engine::general_purpose::STANDARD.decode(msg["data"].as_str().unwrap_or("")).unwrap_or_default();
                if let Some(sink) = self.sinks.lock().unwrap().get_mut(msg["id"].as_str().unwrap_or("")) {
                    sink.feed(msg["offset"].as_u64().unwrap_or(0), &data);
                }
            }
            "exit" => {
                if let Some(sink) = self.sinks.lock().unwrap().remove(msg["id"].as_str().unwrap_or("")) {
                    // A last line without its newline still counts.
                    if sink.lines && !sink.pending.is_empty() {
                        let end = sink.at + sink.pending.len() as u64;
                        let _ = sink.tx.send(Out::Line(String::from_utf8_lossy(&sink.pending).into_owned(), end));
                    }
                    let _ = sink.tx.send(Out::Exit);
                }
            }
            _ => {
                let Some(r) = msg["ref"].as_u64() else { return };
                // Before any of its output is read: the keeper sends the
                // answer first, so the sink must be in place by then.
                if msg["op"] == "spawned" {
                    if let (Some(sink), Some(id)) = (self.spawning.lock().unwrap().remove(&r), msg["id"].as_str()) {
                        self.sinks.lock().unwrap().insert(id.to_string(), sink);
                    }
                } else {
                    self.spawning.lock().unwrap().remove(&r);
                }
                if let Some(tx) = self.replies.lock().unwrap().remove(&r) {
                    let _ = tx.send(msg);
                }
            }
        }
    }

    /// The keeper went away: its processes went with it (their pipes closed).
    fn lost(&self) {
        self.dead.store(true, Ordering::Relaxed);
        if self.outside {
            eprintln!("yardd: lost the connection to the keeper");
        }
        for (_, sink) in self.sinks.lock().unwrap().drain() {
            let _ = sink.tx.send(Out::Exit);
        }
        self.replies.lock().unwrap().clear();
        self.spawning.lock().unwrap().clear();
    }

    pub fn alive(&self) -> bool {
        !self.dead.load(Ordering::Relaxed) && !self.tx.is_closed()
    }

    fn send(&self, msg: Value) {
        let _ = self.tx.send(msg.to_string());
    }

    async fn request(&self, mut msg: Value, sink: Option<Sink>) -> Result<Value> {
        let r = self.next.fetch_add(1, Ordering::Relaxed);
        msg["ref"] = json!(r);
        let (tx, rx) = oneshot::channel();
        self.replies.lock().unwrap().insert(r, tx);
        if let Some(sink) = sink {
            self.spawning.lock().unwrap().insert(r, sink);
        }
        self.send(msg);
        let reply = tokio::time::timeout(Duration::from_secs(15), rx)
            .await
            .map_err(|_| anyhow!("the keeper did not answer"))?
            .map_err(|_| anyhow!("the keeper went away"))?;
        if reply["op"] == "error" {
            bail!("{}", reply["message"].as_str().unwrap_or("the keeper refused"));
        }
        Ok(reply)
    }

    /// Processes the keeper had when this yardd connected.
    pub fn procs(&self) -> Vec<Value> {
        self.hello.lock().unwrap()["procs"].as_array().cloned().unwrap_or_default()
    }

    /// Take over a process an earlier yardd started: its output from `from`.
    pub fn adopt(self: &Arc<Self>, p: &Value, from: u64, lines: bool) -> (Proc, mpsc::UnboundedReceiver<Out>) {
        let id = p["id"].as_str().unwrap_or("").to_string();
        let (tx, rx) = mpsc::unbounded_channel();
        self.sinks.lock().unwrap().insert(id.clone(), Sink { lines, pending: Vec::new(), at: from, tx });
        self.send(json!({ "op": "attach", "id": id, "from": from }));
        let proc = Proc { id, pid: p["pid"].as_u64().unwrap_or(0) as u32, keeper: self.clone() };
        (proc, rx)
    }

    /// The output up to `offset` was handled and saved.
    pub fn ack(&self, id: &str, offset: u64) {
        if self.outside {
            self.send(json!({ "op": "ack", "id": id, "offset": offset }));
        }
    }
}

/// A process the keeper runs for yardd.
#[derive(Clone)]
pub struct Proc {
    pub id: String,
    pub pid: u32,
    keeper: Arc<Keeper>,
}

impl Proc {
    pub fn write(&self, data: &[u8]) {
        self.keeper.send(json!({ "op": "write", "id": self.id, "data": base64::engine::general_purpose::STANDARD.encode(data) }));
    }

    pub fn write_line(&self, line: &str) {
        let mut data = Vec::with_capacity(line.len() + 1);
        data.extend_from_slice(line.as_bytes());
        data.push(b'\n');
        self.write(&data);
    }

    pub fn resize(&self, cols: u16, rows: u16) {
        self.keeper.send(json!({ "op": "resize", "id": self.id, "cols": cols, "rows": rows }));
    }

    pub fn kill(&self) {
        self.keeper.send(json!({ "op": "kill", "id": self.id }));
    }

    /// Done with it: the keeper drops its record (killing it if it still runs).
    pub fn forget(&self, app: &App) {
        self.keeper.send(json!({ "op": "forget", "id": self.id }));
        app.store.live_drop_prefix(&live_prefix(&self.id));
    }

    /// Its processes outlive this yardd, so what it handled is worth saving.
    pub fn kept(&self) -> bool {
        self.keeper.outside
    }

    /// Hold while handling the line that ends at `end`: its events and this
    /// offset are saved together, then the keeper may drop the line.
    pub fn processed(&self, app: &App, end: u64) -> Option<crate::store::LineGuard> {
        self.kept().then(|| app.store.line(&self.id, end))
    }

    /// A value kept with this process across restarts (see `live_prefix`).
    pub fn save(&self, app: &App, key: &str, value: Option<Value>) {
        if self.kept() {
            app.store.live(&format!("{}{key}", live_prefix(&self.id)), value);
        }
    }
}

/// Saved values of a process start with this; they go with it.
pub fn live_prefix(id: &str) -> String {
    format!("p:{id}:")
}

/// What a saved process value is called without its prefix.
pub fn saved<'a>(live: &'a HashMap<String, Value>, id: &str) -> impl Iterator<Item = (&'a str, &'a Value)> {
    let prefix = live_prefix(id);
    live.iter().filter_map(move |(k, v)| k.strip_prefix(&prefix).map(|rest| (rest, v)))
}

/// What to run: built from a `tokio::process::Command` so the engines keep
/// building theirs as before.
pub struct Spec {
    pub program: String,
    pub args: Vec<String>,
    pub env: Vec<(String, String)>,
    pub cwd: Option<String>,
    /// Pass the process's stderr through to the keeper's log.
    pub stderr: bool,
    pub pty: Option<(u16, u16)>,
    pub tag: Value,
}

impl Spec {
    /// The command as yardd would have run it: yardd's environment with the
    /// command's changes, in yardd's folder unless it names one. The keeper
    /// may be older than this yardd and have another environment, so the
    /// whole of it is sent.
    pub fn from_command(cmd: &tokio::process::Command, tag: Value) -> Spec {
        let std = cmd.as_std();
        let mut env: HashMap<String, String> = std::env::vars().collect();
        for (k, v) in std.get_envs() {
            let k = k.to_string_lossy().into_owned();
            match v {
                Some(v) => {
                    env.insert(k, v.to_string_lossy().into_owned());
                }
                None => {
                    env.remove(&k);
                }
            }
        }
        let cwd = std
            .get_current_dir()
            .map(Path::to_path_buf)
            .or_else(|| std::env::current_dir().ok())
            .map(|d| d.to_string_lossy().into_owned());
        Spec {
            program: std.get_program().to_string_lossy().into_owned(),
            args: std.get_args().map(|a| a.to_string_lossy().into_owned()).collect(),
            env: env.into_iter().collect(),
            cwd,
            stderr: false,
            pty: None,
            tag,
        }
    }
}

/// Where the keeper connection lives in `App`.
#[derive(Default)]
pub struct Slot {
    current: Arc<Mutex<Option<Arc<Keeper>>>>,
    /// One start at a time.
    starting: tokio::sync::Mutex<()>,
}

impl Slot {
    pub fn get(&self) -> Option<Arc<Keeper>> {
        self.current.lock().unwrap().clone()
    }

    /// True when this yardd's children survive its restart.
    pub fn live(&self) -> bool {
        self.get().is_some_and(|k| k.outside && k.alive())
    }
}

/// Start a process through the keeper. Lines: JSON-lines engines; a PTY
/// (`spec.pty`) gives chunks.
pub async fn spawn(app: &App, spec: Spec) -> Result<(Proc, mpsc::UnboundedReceiver<Out>)> {
    let keeper = current(app).await;
    let (tx, rx) = mpsc::unbounded_channel();
    let sink = Sink { lines: spec.pty.is_none(), pending: Vec::new(), at: 0, tx };
    let mut msg = json!({
        "op": "spawn",
        "cmd": spec.program,
        "args": spec.args,
        "env": spec.env.iter().map(|(k, v)| json!([k, v])).collect::<Vec<_>>(),
        "cwd": spec.cwd,
        "stderr": if spec.stderr { "inherit" } else { "null" },
        "tag": spec.tag,
    });
    if let Some((cols, rows)) = spec.pty {
        msg["pty"] = json!({ "cols": cols, "rows": rows });
    }
    let reply = keeper.request(msg, Some(sink)).await?;
    let id = reply["id"].as_str().context("the keeper gave no id")?.to_string();
    let pid = reply["pid"].as_u64().unwrap_or(0) as u32;
    Ok((Proc { id, pid, keeper }, rx))
}

/// The keeper to use now: the one connected, else a fresh connection (and
/// keeper), else one inside this yardd.
pub async fn current(app: &App) -> Arc<Keeper> {
    if let Some(k) = app.keeper.get().filter(|k| k.alive()) {
        return k;
    }
    let _one = app.keeper.starting.lock().await;
    if let Some(k) = app.keeper.get().filter(|k| k.alive()) {
        return k;
    }
    let k = match outside(app).await {
        Ok(k) => k,
        Err(e) => {
            if enabled() {
                eprintln!("yardd: no keeper ({e:#}); engines and terminals stop with yardd");
            }
            inside().await
        }
    };
    *app.keeper.current.lock().unwrap() = Some(k.clone());
    k
}

fn enabled() -> bool {
    !matches!(std::env::var("YARD_KEEPER").as_deref(), Ok("off" | "0" | "false"))
}

async fn inside() -> Arc<Keeper> {
    let core = keeper::Core::new(true);
    let (tx, rx) = core.connect();
    let k = Keeper::new(tx, rx, false);
    let hello = k.request(json!({ "op": "hello" }), None).await.unwrap_or(Value::Null);
    *k.hello.lock().unwrap() = hello;
    k
}

/// Connect to the data dir's keeper, starting one if none answers.
async fn outside(app: &App) -> Result<Arc<Keeper>> {
    if !enabled() {
        bail!("turned off by YARD_KEEPER");
    }
    let data = crate::store::data_dir();
    let socket = keeper::socket_path(&data);
    if let Ok(k) = connect(&socket).await {
        return check(app, k);
    }
    launch(&data, &socket)?;
    for _ in 0..100 {
        tokio::time::sleep(Duration::from_millis(50)).await;
        if let Ok(k) = connect(&socket).await {
            return check(app, k);
        }
    }
    bail!("the keeper did not answer on {}", socket.display())
}

/// A keeper this yardd cannot speak to is left alone, never stopped: it may
/// hold another yardd's live turns. It exits by itself once it has none.
fn check(app: &App, k: Arc<Keeper>) -> Result<Arc<Keeper>> {
    let protocol = k.hello.lock().unwrap()["protocol"].as_u64().unwrap_or(0);
    if SUPPORTED.contains(&protocol) {
        return Ok(k);
    }
    replace_later(app.keeper.current.clone());
    bail!("the keeper speaks protocol {protocol}, this yardd {SUPPORTED:?}")
}

/// Retry now and then, so the keeper is used once the old one has gone.
fn replace_later(slot: Arc<Mutex<Option<Arc<Keeper>>>>) {
    static WAITING: AtomicBool = AtomicBool::new(false);
    if WAITING.swap(true, Ordering::Relaxed) {
        return;
    }
    tokio::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(30)).await;
            let data = crate::store::data_dir();
            let socket = keeper::socket_path(&data);
            if connect(&socket).await.is_err() && launch(&data, &socket).is_ok() {
                for _ in 0..100 {
                    tokio::time::sleep(Duration::from_millis(50)).await;
                    if let Ok(k) = connect(&socket).await {
                        if SUPPORTED.contains(&k.hello.lock().unwrap()["protocol"].as_u64().unwrap_or(0)) {
                            eprintln!("yardd: the old keeper is gone; new processes go to a new one");
                            *slot.lock().unwrap() = Some(k);
                            WAITING.store(false, Ordering::Relaxed);
                            return;
                        }
                    }
                }
            }
        }
    });
}

async fn connect(socket: &Path) -> Result<Arc<Keeper>> {
    let stream = tokio::net::UnixStream::connect(socket).await?;
    let (read, mut write) = stream.into_split();
    let (to_keeper, mut outgoing) = mpsc::unbounded_channel::<String>();
    let (incoming, from_keeper) = mpsc::unbounded_channel::<String>();
    tokio::spawn(async move {
        while let Some(line) = outgoing.recv().await {
            if write.write_all(line.as_bytes()).await.is_err() || write.write_all(b"\n").await.is_err() {
                break;
            }
        }
    });
    tokio::spawn(async move {
        let mut lines = BufReader::new(read).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            if incoming.send(line).is_err() {
                break;
            }
        }
    });
    let k = Keeper::new(to_keeper, from_keeper, true);
    let hello = k.request(json!({ "op": "hello", "protocol": keeper::PROTOCOL, "version": env!("CARGO_PKG_VERSION") }), None).await?;
    *k.hello.lock().unwrap() = hello;
    Ok(k)
}

/// This binary, even after an update replaced the file it ran from.
fn exe() -> Result<PathBuf> {
    let exe = std::env::current_exe()?;
    let text = exe.to_string_lossy();
    Ok(match text.strip_suffix(" (deleted)") {
        Some(path) => PathBuf::from(path),
        None => exe,
    })
}

/// yardd runs as a systemd service (not merely below one): its restart
/// would kill everything in its cgroup, so the keeper needs a unit of its own.
fn under_systemd() -> bool {
    if std::env::var_os("INVOCATION_ID").is_none() {
        return false;
    }
    match std::env::var("SYSTEMD_EXEC_PID") {
        Ok(pid) => pid.trim() == std::process::id().to_string(),
        // systemd before 248 does not say; then the service's own process
        // is the one systemd started.
        Err(_) => std::fs::read_to_string(format!("/proc/{}/comm", unsafe { libc::getppid() })).is_ok_and(|c| c.trim() == "systemd"),
    }
}

fn launch(data: &Path, socket: &Path) -> Result<()> {
    let exe = exe()?;
    std::fs::create_dir_all(data)?;
    if under_systemd() {
        let unit = format!("yard-keeper-{:012x}", keeper::hash(&data.to_string_lossy()) & 0xffff_ffff_ffff);
        let mut cmd = std::process::Command::new("systemd-run");
        cmd.args(["--user", "--quiet", "--collect", &format!("--unit={unit}"), "--description=Switchyard keeper"]);
        if let Ok(secs) = std::env::var("YARD_KEEPER_ORPHAN_SECS") {
            cmd.arg(format!("--setenv=YARD_KEEPER_ORPHAN_SECS={secs}"));
        }
        cmd.arg("--").arg(&exe).arg("keeper").arg("--socket").arg(socket);
        match cmd.output() {
            Ok(out) if out.status.success() => return Ok(()),
            Ok(out) => eprintln!("yardd: systemd-run could not start the keeper: {}", String::from_utf8_lossy(&out.stderr).trim()),
            Err(e) => eprintln!("yardd: systemd-run: {e}"),
        }
        eprintln!("yardd: starting the keeper inside yardd's service instead; a restart of the service will stop its processes");
    }
    let log = std::fs::OpenOptions::new().create(true).append(true).open(data.join("keeper.log"))?;
    let mut cmd = std::process::Command::new(&exe);
    cmd.arg("keeper")
        .arg("--socket")
        .arg(socket)
        .current_dir("/")
        .stdin(std::process::Stdio::null())
        .stdout(log.try_clone()?)
        .stderr(log);
    // Its own session: no terminal hangup, no signal to yardd's group (the
    // Mac app, `verify/yv iso`) reaches it.
    unsafe {
        use std::os::unix::process::CommandExt;
        cmd.pre_exec(|| {
            libc::setsid();
            Ok(())
        });
    }
    let mut child = cmd.spawn().context("could not start the keeper")?;
    // Reaped if it exits while this yardd runs; it outlives yardd otherwise.
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

/// Sessions whose turn goes on in a process the keeper still has: a Claude
/// sidecar, a Codex app-server with the session's turn (or its `turn/start`)
/// open, an ACP agent with the session's prompt open. Their turns are not
/// closed out at startup.
pub fn alive_turns(keeper: &Keeper, live: &HashMap<String, Value>) -> std::collections::HashSet<String> {
    let mut alive = std::collections::HashSet::new();
    for p in keeper.procs() {
        let id = p["id"].as_str().unwrap_or("");
        let tag = &p["tag"];
        match tag["kind"].as_str().unwrap_or("") {
            "claude" => {
                if let Some(sid) = tag["sid"].as_str() {
                    alive.insert(sid.to_string());
                }
            }
            "codex" => {
                for (key, value) in saved(live, id) {
                    let sid = if key.starts_with("codex-thread:") {
                        value.as_str().filter(|sid| live.contains_key(&format!("s:{sid}:codex-turn")))
                    } else if key.starts_with("codex-rpc:") {
                        value["sid"].as_str()
                    } else {
                        None
                    };
                    if let Some(sid) = sid {
                        alive.insert(sid.to_string());
                    }
                }
            }
            "acp" => {
                for (key, value) in saved(live, id) {
                    if let (true, Some(sid)) = (key.starts_with("acp-prompt:"), value["sid"].as_str()) {
                        alive.insert(sid.to_string());
                    }
                }
            }
            _ => {}
        }
    }
    alive
}

/// Take over every process the keeper had when this yardd started: each
/// goes back to its session, engine account or terminal, and reads on from
/// the output the last yardd had not handled. One whose owner is gone (a
/// deleted session, a private thread, a removed account) is stopped.
pub fn reattach(app: &Arc<App>, keeper: &Arc<Keeper>, live: &HashMap<String, Value>) {
    let procs = keeper.procs();
    let mut adopted = 0;
    for p in &procs {
        let id = p["id"].as_str().unwrap_or("").to_string();
        let tag = &p["tag"];
        let kind = tag["kind"].as_str().unwrap_or("");
        let sid = tag["sid"].as_str().unwrap_or("");
        let account = tag["account"].as_str().unwrap_or("");
        let account_known = account == crate::accounts::DEFAULT || app.accounts.all().iter().any(|a| a.id == account);
        let owned = match kind {
            "claude" | "term" => app.meta(sid).is_some(),
            "codex" | "acp" => account_known,
            _ => false,
        };
        if !owned {
            keeper.send(json!({ "op": "forget", "id": id }));
            app.store.live_drop_prefix(&live_prefix(&id));
            continue;
        }
        let from = live.get(&format!("{}off", live_prefix(&id))).and_then(|v| v.as_u64()).unwrap_or(0);
        let exited = p["exit"].is_object();
        let (proc, out) = keeper.adopt(p, if kind == "term" { 0 } else { from }, kind != "term");
        match kind {
            "claude" => crate::claude::adopt(app, sid, proc, out),
            "codex" => crate::codex::adopt(app, account, proc, out, live),
            "acp" => crate::acp::adopt(app, tag["engine"].as_str().unwrap_or(""), account, proc, out, live),
            _ => crate::pty::adopt(app, tag, proc, out, exited),
        }
        adopted += 1;
    }
    // Saved state of processes that are gone.
    let kept: std::collections::HashSet<&str> = procs.iter().filter_map(|p| p["id"].as_str()).collect();
    let mut stale = std::collections::HashSet::new();
    for key in live.keys() {
        if let Some(id) = key.strip_prefix("p:").and_then(|rest| rest.split(':').next()) {
            if !kept.contains(id) {
                stale.insert(id.to_string());
            }
        }
    }
    for id in stale {
        app.store.live_drop_prefix(&live_prefix(&id));
    }
    if keeper.outside {
        let pid = keeper.hello.lock().unwrap()["pid"].as_u64().unwrap_or(0);
        eprintln!("yardd: keeper pid {pid}, {adopted} running processes picked up");
    }
}

/// Saved offsets go to the keeper once they are on disk.
pub fn ack_saved(app: &Arc<App>) {
    let slot = app.keeper.current.clone();
    app.store.set_acker(Box::new(move |id, offset| {
        if let Some(k) = slot.lock().unwrap().as_ref() {
            k.ack(id, offset);
        }
    }));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sink(lines: bool) -> (Sink, mpsc::UnboundedReceiver<Out>) {
        let (tx, rx) = mpsc::unbounded_channel();
        (Sink { lines, pending: Vec::new(), at: 0, tx }, rx)
    }

    fn drain(rx: &mut mpsc::UnboundedReceiver<Out>) -> Vec<(String, u64)> {
        let mut out = Vec::new();
        while let Ok(o) = rx.try_recv() {
            if let Out::Line(l, end) = o {
                out.push((l, end));
            }
        }
        out
    }

    #[test]
    fn lines_carry_the_offset_where_they_end() {
        let (mut s, mut rx) = sink(true);
        s.feed(0, b"{\"a\":1}\n{\"b\"");
        s.feed(12, b":2}\n");
        assert_eq!(drain(&mut rx), vec![("{\"a\":1}".to_string(), 8), ("{\"b\":2}".to_string(), 16)]);
    }

    #[test]
    fn a_replay_that_overlaps_what_was_handled_is_not_handled_twice() {
        let (mut s, mut rx) = sink(true);
        s.feed(0, b"one\ntwo\n");
        assert_eq!(drain(&mut rx).len(), 2);
        // The keeper sends from an earlier offset again (an ack that was not
        // saved yet): only what is new comes out.
        s.feed(4, b"two\nthree\n");
        assert_eq!(drain(&mut rx), vec![("three".to_string(), 14)]);
    }

    #[test]
    fn a_restarted_reader_starts_at_the_saved_offset() {
        let (tx, mut rx) = mpsc::unbounded_channel();
        let mut s = Sink { lines: true, pending: Vec::new(), at: 8, tx };
        s.feed(8, b"three\n");
        assert_eq!(drain(&mut rx), vec![("three".to_string(), 14)]);
    }

    #[test]
    fn lost_output_drops_the_half_line_before_it() {
        let (mut s, mut rx) = sink(true);
        s.feed(0, b"whole\nhal");
        s.feed(20, b"next\n");
        assert_eq!(drain(&mut rx), vec![("whole".to_string(), 6), ("next".to_string(), 25)]);
    }

    #[test]
    fn terminal_output_keeps_its_offsets() {
        let (mut s, mut rx) = sink(false);
        s.feed(0, b"abc");
        s.feed(2, b"cde");
        let mut got = Vec::new();
        while let Ok(Out::Data(d, at)) = rx.try_recv() {
            got.push((d, at));
        }
        assert_eq!(got, vec![(b"abc".to_vec(), 0), (b"de".to_vec(), 3)]);
    }
}
