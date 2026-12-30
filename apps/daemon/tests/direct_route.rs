mod common;
use common::*;
use serde_json::{json, Value};
use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU16, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio_rustls::rustls::pki_types::{CertificateDer, PrivateKeyDer};
use tokio_rustls::rustls::ServerConfig;
use tokio_rustls::TlsAcceptor;

const SECTIONS: &str =
    "[req]\ndistinguished_name=dn\n[dn]\n[ca]\nbasicConstraints=critical,CA:TRUE\n[leaf]\nbasicConstraints=CA:FALSE\nsubjectAltName=DNS:localhost,DNS:box.invalid,IP:127.0.0.1\n";

struct Certs {
    ca: String,
    chain: String,
    key: String,
}

fn certs(dir: &Path) -> Certs {
    let path = |name: &str| dir.join(name).to_str().unwrap().to_string();
    let conf = path("tls.cnf");
    fs::write(&conf, SECTIONS).unwrap();
    let (ca, ca_key, csr, chain, key) = (path("ca.pem"), path("ca.key"), path("leaf.csr"), path("leaf.pem"), path("leaf.key"));
    let openssl = |line: String| {
        let out = std::process::Command::new("openssl").args(line.split_whitespace()).output().expect("openssl runs");
        assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
    };
    openssl(format!("req -config {conf} -extensions ca -x509 -newkey rsa:2048 -nodes -keyout {ca_key} -out {ca} -days 2 -subj /CN=TEST-ca"));
    openssl(format!("req -config {conf} -newkey rsa:2048 -nodes -keyout {key} -out {csr} -subj /CN=TEST-box"));
    openssl(format!("x509 -req -in {csr} -CA {ca} -CAkey {ca_key} -CAcreateserial -days 2 -extfile {conf} -extensions leaf -out {chain}"));
    Certs { ca, chain, key }
}

fn acceptor(certs: &Certs) -> TlsAcceptor {
    let chain = pem::parse_many(fs::read(&certs.chain).unwrap()).unwrap().into_iter().map(|p| CertificateDer::from(p.into_contents())).collect();
    let key = PrivateKeyDer::try_from(pem::parse(fs::read(&certs.key).unwrap()).unwrap().into_contents()).unwrap();
    let provider = Arc::new(tokio_rustls::rustls::crypto::ring::default_provider());
    let config = ServerConfig::builder_with_provider(provider).with_safe_default_protocol_versions().unwrap().with_no_client_auth();
    TlsAcceptor::from(Arc::new(config.with_single_cert(chain, key).unwrap()))
}

#[derive(Clone)]
struct Front {
    port: u16,
    to: Arc<AtomicU16>,
    tls: TlsAcceptor,
    closed: Arc<AtomicBool>,
    opened: Arc<AtomicUsize>,
    said: Arc<Mutex<Vec<u8>>>,
}

impl Front {
    async fn open(certs: &Certs, to: u16) -> Front {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let front = Front {
            port: listener.local_addr().unwrap().port(),
            to: Arc::new(AtomicU16::new(to)),
            tls: acceptor(certs),
            closed: Default::default(),
            opened: Default::default(),
            said: Default::default(),
        };
        let serving = front.clone();
        tokio::spawn(async move {
            while let Ok((socket, _)) = listener.accept().await {
                if !serving.closed.load(Ordering::SeqCst) {
                    tokio::spawn(serving.clone().carry(socket));
                }
            }
        });
        front
    }

    async fn carry(self, socket: TcpStream) {
        let Ok(near) = self.tls.accept(socket).await else { return };
        self.opened.fetch_add(1, Ordering::SeqCst);
        let mut far = TcpStream::connect(("127.0.0.1", self.to.load(Ordering::SeqCst))).await.unwrap();
        let (mut near_read, mut near_write) = tokio::io::split(near);
        let (mut far_read, mut far_write) = far.split();
        let up = async {
            let mut buf = [0u8; 8192];
            while let Ok(n @ 1..) = near_read.read(&mut buf).await {
                self.said.lock().unwrap().extend_from_slice(&buf[..n]);
                if far_write.write_all(&buf[..n]).await.is_err() {
                    break;
                }
            }
        };
        let until_closed = async {
            while !self.closed.load(Ordering::SeqCst) {
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        };
        tokio::select! {
            _ = up => {}
            _ = tokio::io::copy(&mut far_read, &mut near_write) => {}
            _ = until_closed => {}
        }
    }

    fn address(&self) -> String {
        format!("https://localhost.:{}", self.port)
    }

    fn close(&self, closed: bool) {
        self.closed.store(closed, Ordering::SeqCst);
    }

    fn said_after_the_handshake(&self) -> usize {
        let said = self.said.lock().unwrap();
        let end = said.windows(4).rposition(|w| w == b"\r\n\r\n").expect("a handshake") + 4;
        said.len() - end
    }
}

struct FakeSsh {
    program: String,
    log: std::path::PathBuf,
    config: std::path::PathBuf,
    mute: Arc<AtomicBool>,
}

impl FakeSsh {
    fn install(sb: &Sandbox) -> FakeSsh {
        let program = sb.root.join("fake-ssh");
        let log = sb.root.join("fake-ssh.log");
        let config = sb.root.join("fake-ssh.config");
        fs::write(&log, "").unwrap();
        fs::write(&config, "user me\nhostname box\nproxyusefdpass no\n").unwrap();
        fs::write(
            &program,
            format!("#!/bin/bash\n[ \"$1\" = -G ] && exec cat '{}'\necho \"$$ $*\" >> '{}'\nexec sleep 300\n", config.display(), log.display()),
        )
        .unwrap();
        std::process::Command::new("chmod").args(["+x", program.to_str().unwrap()]).status().unwrap();
        let ssh = FakeSsh { program: program.to_str().unwrap().to_string(), log, config, mute: Default::default() };
        let (log, mute) = (ssh.log.clone(), ssh.mute.clone());
        tokio::spawn(async move {
            let mut seen = 0;
            loop {
                let text = fs::read_to_string(&log).unwrap_or_default();
                for line in text.lines().skip(seen) {
                    seen += 1;
                    let forward = line.split_whitespace().skip_while(|w| *w != "-L").nth(1).unwrap().split(':').map(str::to_string).collect::<Vec<_>>();
                    let first = seen == 1;
                    tokio::spawn(forward_port(forward[1].parse().unwrap(), forward[3].parse().unwrap(), first.then(|| mute.clone())));
                }
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        });
        ssh
    }

    fn goes_through_a_proxy(&self, sb: &Sandbox) -> std::path::PathBuf {
        let proxy = sb.root.join("fake-proxy");
        let used = sb.root.join("fake-proxy.log");
        let script = format!("#!/bin/bash\necho \"$$ $1\" >> '{}'\nexec 3<>/dev/tcp/127.0.0.1/$2\ncat <&3 &\nexec cat >&3\n", used.display());
        fs::write(&proxy, script).unwrap();
        fs::write(&self.config, format!("user me\nhostname box\nproxyusefdpass no\nproxycommand /bin/bash {} %h %p\n", proxy.display())).unwrap();
        used
    }

    fn pids(&self) -> Vec<String> {
        fs::read_to_string(&self.log).unwrap().lines().map(|l| l.split_whitespace().next().unwrap().to_string()).collect()
    }
}

async fn forward_port(from: u16, to: u16, mute: Option<Arc<AtomicBool>>) {
    let listener = TcpListener::bind(("127.0.0.1", from)).await.unwrap();
    while let Ok((near, _)) = listener.accept().await {
        let mute = mute.clone();
        tokio::spawn(async move {
            let Ok(far) = TcpStream::connect(("127.0.0.1", to)).await else { return };
            let ((mut near_read, mut near_write), (mut far_read, mut far_write)) = (near.into_split(), far.into_split());
            let up = tokio::spawn(async move { tokio::io::copy(&mut near_read, &mut far_write).await });
            let mut buf = vec![0u8; 65536];
            while let Ok(n @ 1..) = far_read.read(&mut buf).await {
                if mute.as_ref().is_some_and(|m| m.load(Ordering::SeqCst)) {
                    continue;
                }
                if near_write.write_all(&buf[..n]).await.is_err() {
                    break;
                }
            }
            up.abort();
        });
    }
}

fn alive(pid: &str) -> bool {
    std::process::Command::new("kill").args(["-0", pid]).stderr(std::process::Stdio::null()).status().unwrap().success()
}

async fn gone(pid: &str) {
    for _ in 0..1000 {
        if !alive(pid) {
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("the tunnel {pid} still runs");
}

fn riding(route: &'static str) -> impl Fn(&Value) -> bool {
    move |m| m["op"] == "hosts" && m["hosts"][0]["status"] == "connected" && m["hosts"][0]["route"] == route
}

fn ssh_host(port: u16) -> Value {
    json!({ "op": "host.add", "name": "box", "kind": "ssh", "destination": "me@box", "remotePort": port })
}

async fn echo(c: &mut Client, sid: &str, text: &str) {
    let from = c.next_seq(sid);
    c.send(json!({ "op": "session.send", "sessionId": sid, "text": text })).await;
    assert_eq!(c.wait_turn_done(sid, from).await["status"], "completed");
}

#[tokio::test]
async fn a_host_added_over_ssh_moves_to_its_own_address_and_back_when_that_fails() {
    let remote_sb = Sandbox::new("direct-remote");
    let hub_sb = Sandbox::new("direct-hub");
    let certs = certs(&hub_sb.root);
    let front = Front::open(&certs, 0).await;
    let remote = remote_sb.start_with(&[("YARD_ALLOW_ORIGIN", &front.address())]);
    front.to.store(remote.port, Ordering::SeqCst);
    let ssh = FakeSsh::install(&hub_sb);
    let env = [("YARD_SSH", ssh.program.as_str()), ("SSL_CERT_FILE", certs.ca.as_str())];
    let hub = hub_sb.start_with(&env);
    let mut c = hub.client().await;

    c.send(ssh_host(remote.port)).await;
    let hosts = c.wait_for("the direct route", riding("direct")).await;
    assert!(hosts["hosts"][0]["direct"].is_null(), "the page learns no address it does not need");
    let host = hosts["hosts"][0]["id"].as_str().unwrap().to_string();
    let first = ssh.pids()[0].clone();
    gone(&first).await;

    let sid = c.create(&remote_sb.folder("proj"), "TEST-direct", json!({ "host": host })).await;
    assert_eq!(c.wait_turn_done(&sid, 0).await["status"], "completed");
    let saved: Value = serde_json::from_str(&fs::read_to_string(hub_sb.data().join("hosts.json")).unwrap()).unwrap();
    assert_eq!(saved[0]["direct"]["addresses"], json!([front.address()]));

    let from = c.mark();
    front.close(true);
    c.wait_after(from, "the tunnel taking over", riding("ssh")).await;
    c.wait_after(from, "the page's own link again", |m| m["op"] == "host.snapshot").await;
    echo(&mut c, &sid, "TEST-over-ssh").await;

    let from = c.mark();
    front.close(false);
    c.wait_after(from, "the direct route again", riding("direct")).await;
    c.wait_after(from, "the page's own link again", |m| m["op"] == "host.snapshot").await;
    echo(&mut c, &sid, "TEST-direct-again").await;
    drop(c);
    hub.stop();

    let tunnels = ssh.pids().len();
    let hub = hub_sb.start_with(&env);
    let mut c = hub.client().await;
    c.wait_for("the direct route from the start", riding("direct")).await;
    assert_eq!(ssh.pids().len(), tunnels, "a known address needs no tunnel");
    drop(c);
    hub.stop();
    remote.stop();
}

#[tokio::test]
async fn an_address_only_the_ssh_proxy_can_reach_is_used_through_it() {
    let remote_sb = Sandbox::new("proxied-remote");
    let hub_sb = Sandbox::new("proxied-hub");
    let certs = certs(&hub_sb.root);
    let front = Front::open(&certs, 0).await;
    let address = format!("https://box.invalid:{}", front.port);
    let remote = remote_sb.start_with(&[("YARD_ALLOW_ORIGIN", &address)]);
    front.to.store(remote.port, Ordering::SeqCst);
    let ssh = FakeSsh::install(&hub_sb);
    let used = ssh.goes_through_a_proxy(&hub_sb);
    let hub = hub_sb.start_with(&[("YARD_SSH", &ssh.program), ("SSL_CERT_FILE", &certs.ca)]);
    let mut c = hub.client().await;

    c.send(ssh_host(remote.port)).await;
    let hosts = c.wait_for("the direct route", riding("direct")).await;
    let host = hosts["hosts"][0]["id"].as_str().unwrap().to_string();
    gone(&ssh.pids()[0]).await;
    let sid = c.create(&remote_sb.folder("proj"), "TEST-proxied", json!({ "host": host })).await;
    assert_eq!(c.wait_turn_done(&sid, 0).await["status"], "completed");
    let helpers: Vec<String> = fs::read_to_string(&used).unwrap().lines().map(str::to_string).collect();
    assert!(helpers.iter().all(|l| l.ends_with(" box.invalid")), "{helpers:?}");

    c.send(json!({ "op": "host.remove", "hostId": host })).await;
    for helper in helpers {
        gone(helper.split(' ').next().unwrap()).await;
    }
}

#[tokio::test]
async fn another_crew_at_the_address_hears_nothing_and_ssh_stays() {
    let remote_sb = Sandbox::new("impostor-remote");
    let other_sb = Sandbox::new("impostor-other");
    let hub_sb = Sandbox::new("impostor-hub");
    let certs = certs(&hub_sb.root);
    let other = other_sb.start();
    let front = Front::open(&certs, other.port).await;
    let remote = remote_sb.start_with(&[("YARD_ALLOW_ORIGIN", &front.address())]);
    let ssh = FakeSsh::install(&hub_sb);
    let hub = hub_sb.start_with(&[("YARD_SSH", &ssh.program), ("SSL_CERT_FILE", &certs.ca)]);
    let mut c = hub.client().await;

    c.send(ssh_host(remote.port)).await;
    c.wait_for("the tunnel", riding("ssh")).await;
    for _ in 0..500 {
        if front.opened.load(Ordering::SeqCst) >= 3 {
            break;
        }
        c.drain_for(Duration::from_millis(20)).await;
    }
    assert!(front.opened.load(Ordering::SeqCst) >= 3, "the address was tried");
    assert_eq!(front.said_after_the_handshake(), 0);
    assert!(!c.log.iter().any(riding("direct")));
    assert!(alive(&ssh.pids()[0]));
    assert_eq!(ssh.pids().len(), 1);
}

#[tokio::test]
async fn a_tunnel_that_goes_silent_is_replaced() {
    let remote_sb = Sandbox::new("silent-remote");
    let hub_sb = Sandbox::new("silent-hub");
    let remote = remote_sb.start();
    let ssh = FakeSsh::install(&hub_sb);
    let hub = hub_sb.start_with(&[("YARD_SSH", &ssh.program)]);
    let mut c = hub.client().await;
    c.send(ssh_host(remote.port)).await;
    c.wait_for("the tunnel", riding("ssh")).await;

    let from = c.mark();
    ssh.mute.store(true, Ordering::SeqCst);
    let lost = c.wait_after(from, "the silence noticed", |m| m["op"] == "hosts" && m["hosts"][0]["status"] != "connected").await;
    assert!(lost["hosts"][0]["noDaemon"].is_null(), "silence does not mean Crew is missing: {lost}");
    c.wait_after(from, "a second tunnel", riding("ssh")).await;
    assert_eq!(ssh.pids().len(), 2);
    gone(&ssh.pids()[0]).await;
}

#[tokio::test]
async fn a_host_can_be_added_by_its_address_alone() {
    let remote_sb = Sandbox::new("address-remote");
    let hub_sb = Sandbox::new("address-hub");
    let certs = certs(&hub_sb.root);
    let remote = remote_sb.start();
    let front = Front::open(&certs, remote.port).await;
    let hub = hub_sb.start_with(&[("SSL_CERT_FILE", &certs.ca)]);
    let mut c = hub.client().await;
    let from = c.mark();
    c.send(json!({ "op": "host.add", "name": "plain", "kind": "direct", "url": "http://box.example" })).await;
    assert!(c.wait_error(from, "host.add").await.contains("https://"));
    c.send(json!({ "op": "host.add", "name": "box", "kind": "direct", "url": front.address() })).await;
    let hosts = c.wait_for("the direct route", riding("direct")).await;
    let host = hosts["hosts"][0]["id"].as_str().unwrap().to_string();
    let sid = c.create(&remote_sb.folder("proj"), "TEST-address", json!({ "host": host })).await;
    assert_eq!(c.wait_turn_done(&sid, 0).await["status"], "completed");
}
