use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use anyhow::{ensure, Context, Result};
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use base64::Engine;
use ring::digest;
use ring::rand::SystemRandom;
use ring::signature::{EcdsaKeyPair, ECDSA_P256_SHA256_FIXED_SIGNING};
use serde_json::{json, Value};
use tokio::sync::mpsc;

use crate::notifications::domain::push::{About, Device, Devices, Notice, Turn};
use crate::shared::text::line;

const APPLE: &str = "https://api.push.apple.com";

const TOPIC: &str = "sh.giovani.switchyard.mobile";

const TURNS: usize = 2_048;

const HEARD: [&str; 6] = ["turn_started", "assistant_message", "error", "approval_request", "turn_completed", "fatal"];

pub struct Push {
    registry: Arc<Registry>,
    queue: mpsc::Sender<Notice>,
    turns: Mutex<HashMap<String, Turn>>,
}

pub(in crate::notifications) struct Registry {
    file: PathBuf,
    devices: Mutex<Devices>,
}

impl Registry {
    fn update(&self, change: impl FnOnce(&mut Devices)) -> Result<()> {
        let mut devices = self.devices.lock().unwrap();
        let mut next = devices.clone();
        change(&mut next);
        if *devices == next {
            return Ok(());
        }
        ensure!(next.len() <= 32, "too many devices");
        let tmp = self.file.with_extension(format!("{}.tmp", now_nanos()));
        let mut f = fs::OpenOptions::new().create_new(true).write(true).mode(0o600).open(&tmp)?;
        f.write_all(&serde_json::to_vec(&next)?)?;
        f.sync_all()?;
        fs::rename(tmp, &self.file)?;
        *devices = next;
        Ok(())
    }
}

impl Push {
    pub fn load(data: &Path) -> Option<Self> {
        let config = data.join("apns.json");
        if !config.exists() {
            return None;
        }
        match Self::start(data, &config) {
            Ok(push) => Some(push),
            Err(_) => {
                eprintln!("yardd: push unavailable, check apns.json, private key permissions and push-devices.json");
                None
            }
        }
    }

    fn start(data: &Path, config: &Path) -> Result<Self> {
        let cfg: Value = serde_json::from_slice(&fs::read(config)?)?;
        let provider = Provider::new(cfg["teamId"].as_str().context("team")?, Path::new(cfg["keyPath"].as_str().context("key")?))?;
        let file = data.join("push-devices.json");
        let devices: Devices = if file.exists() { serde_json::from_slice(&fs::read(&file)?)? } else { HashMap::new() };
        let registry = Arc::new(Registry { file, devices: Mutex::new(devices) });
        let (queue, rx) = mpsc::channel(64);
        tokio::spawn(provider.run(APPLE, registry.clone(), rx));
        Ok(Self { registry, queue, turns: Mutex::default() })
    }

    pub fn register(&self, msg: &Value) -> Result<bool> {
        let id = msg["registration"].as_str().context("registration")?;
        ensure!(
            id.len() == 36
                && id.bytes().enumerate().all(|(i, b)| {
                    if matches!(i, 8 | 13 | 18 | 23) {
                        b == b'-'
                    } else {
                        b.is_ascii_hexdigit()
                    }
                }),
            "bad registration"
        );
        let token = match msg.get("token") {
            Some(Value::Null) => None,
            Some(Value::String(t)) if (32..=512).contains(&t.len()) && t.len() % 2 == 0 && t.bytes().all(|b| b.is_ascii_hexdigit()) => {
                Some(t.to_ascii_lowercase())
            }
            _ => anyhow::bail!("invalid token"),
        };
        self.registry.update(|devices| {
            devices.remove(id);
            if let Some(t) = &token {
                devices.retain(|_, old| old.token() != t);
                devices.insert(id.into(), Device::new(t.clone(), msg["showNames"] == true, msg["showText"] == true));
            }
        })?;
        Ok(token.is_some())
    }

    pub fn asked(&self, sid: &str, from_phone: bool) {
        let mut turns = self.turns.lock().unwrap();
        if turns.len() >= TURNS && !turns.contains_key(sid) {
            turns.retain(|_, turn| turn.started.is_some());
        }
        turns.entry(sid.to_string()).or_default().from_phone = from_phone;
    }

    pub fn forget(&self, sid: &str) {
        self.turns.lock().unwrap().remove(sid);
    }

    pub fn observe(&self, sid: &str, event: &Value, about: impl FnOnce() -> About) {
        let kind = event["type"].as_str().unwrap_or_default();
        if !HEARD.contains(&kind) {
            return;
        }
        let news = {
            let mut turns = self.turns.lock().unwrap();
            let turn = turns.entry(sid.to_string()).or_default();
            turn.hear(event);
            let news = turn.news(event);
            if matches!(kind, "turn_completed" | "fatal") {
                if turn.from_phone {
                    turn.started = None;
                } else {
                    turns.remove(sid);
                }
            }
            news
        };
        let Some(news) = news else { return };
        let devices = self.registry.devices.lock().unwrap().clone();
        if devices.is_empty() {
            return;
        }
        let about = about();
        if news.finished && !about.for_owner {
            return;
        }
        let news = if about.answerable { news } else { news.told_only() };
        let session = STANDARD.encode(digest::digest(&digest::SHA256, sid.as_bytes()));
        if self.queue.try_send(Notice { devices, session, source: line(&about.name, 70), seal: crate::platform::seal::of(event), news }).is_err() {
            eprintln!("yardd: push queue full");
        }
    }
}

pub(in crate::notifications) struct Provider {
    client: reqwest::Client,
    key: EcdsaKeyPair,
    kid: String,
    team: String,
    cached: Option<(u64, String)>,
}

fn now_nanos() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos()
}

impl Provider {
    fn new(team: &str, path: &Path) -> Result<Self> {
        let kid = path.file_stem().and_then(|s| s.to_str()).and_then(|s| s.strip_prefix("AuthKey_")).context("key id")?;
        for id in [team, kid] {
            ensure!(id.len() == 10 && id.bytes().all(|b| b.is_ascii_alphanumeric()), "invalid identifier");
        }
        ensure!(path.is_absolute() && path.metadata()?.permissions().mode() & 0o077 == 0, "key must be private");
        use rustls::pki_types::{pem::PemObject, PrivatePkcs8KeyDer};
        let der = PrivatePkcs8KeyDer::from_pem_file(path)?;
        let key = EcdsaKeyPair::from_pkcs8(&ECDSA_P256_SHA256_FIXED_SIGNING, der.secret_pkcs8_der(), &SystemRandom::new())
            .map_err(|_| anyhow::anyhow!("invalid key"))?;
        crate::platform::tls::crypto();
        let client = reqwest::Client::builder().http2_prior_knowledge().redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_secs(10)).build()?;
        Ok(Self { client, key, kid: kid.into(), team: team.into(), cached: None })
    }

    fn bearer(&mut self, now: u64) -> Result<String> {
        if let Some((issued, jwt)) = &self.cached {
            if (*issued..*issued + 45 * 60).contains(&now) {
                return Ok(jwt.clone());
            }
        }
        let header = URL_SAFE_NO_PAD.encode(json!({"alg":"ES256","kid":self.kid}).to_string());
        let claims = URL_SAFE_NO_PAD.encode(json!({"iss":self.team,"iat":now}).to_string());
        let unsigned = format!("{header}.{claims}");
        let signature = self.key.sign(&SystemRandom::new(), unsigned.as_bytes()).map_err(|_| anyhow::anyhow!("cannot sign"))?;
        let jwt = format!("{unsigned}.{}", URL_SAFE_NO_PAD.encode(signature));
        self.cached = Some((now, jwt.clone()));
        Ok(jwt)
    }

    async fn run(mut self, origin: &str, registry: Arc<Registry>, mut rx: mpsc::Receiver<Notice>) {
        while let Some(notice) = rx.recv().await {
            for (id, device) in &notice.devices {
                let token = device.token();
                for attempt in 0..2 {
                    if registry.devices.lock().unwrap().get(id) != Some(device) {
                        break;
                    }
                    let now = (now_nanos() / 1_000_000_000) as u64;
                    let Ok(jwt) = self.bearer(now) else {
                        eprintln!("yardd: push signing failed");
                        break;
                    };
                    let payload = notice.payload(id, device);
                    let result = self
                        .client
                        .post(format!("{origin}/3/device/{token}"))
                        .bearer_auth(jwt)
                        .header("apns-topic", TOPIC)
                        .header("apns-push-type", "alert")
                        .header("apns-priority", "10")
                        .header("apns-expiration", now + 3600)
                        .header("apns-collapse-id", &notice.session)
                        .header("content-type", "application/json")
                        .body(payload.to_string())
                        .send()
                        .await;
                    let Ok(response) = result else {
                        eprintln!("yardd: push connection failed");
                        break;
                    };
                    let status = response.status().as_u16();
                    if status == 200 {
                        break;
                    }
                    if (status == 429 || status >= 500) && attempt == 0 {
                        tokio::time::sleep(Duration::from_secs(2)).await;
                        continue;
                    }
                    let body = response.bytes().await.unwrap_or_default();
                    let error = serde_json::from_slice::<Value>(&body).unwrap_or_default();
                    if status == 410 || (status == 400 && error["reason"] == "BadDeviceToken") {
                        if registry.update(|devices| devices.retain(|k, v| k != id || v.token() != token)).is_err() {
                            eprintln!("yardd: cannot forget invalid push token");
                        }
                    } else {
                        eprintln!("yardd: Apple rejected push ({status})");
                    }
                    break;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use axum::http::{HeaderMap, StatusCode, Version};
    use axum::routing::post;
    use axum::{Json, Router};
    use ring::signature::{KeyPair, UnparsedPublicKey, ECDSA_P256_SHA256_FIXED};

    use super::*;

    fn push_to(devices: Value) -> (Push, mpsc::Receiver<Notice>) {
        let (queue, notices) = mpsc::channel(8);
        let registry = Arc::new(Registry { file: PathBuf::new(), devices: Mutex::new(serde_json::from_value(devices).unwrap()) });
        (Push { registry, queue, turns: Mutex::default() }, notices)
    }

    fn about(name: &str, for_owner: bool) -> About {
        About { name: name.into(), for_owner, answerable: true }
    }

    fn mine() -> About {
        about("Engineer", true)
    }

    #[test]
    fn each_device_reads_as_much_as_it_asked_for() {
        let (private, named, full) = ("ab".repeat(32), json!({"token":"cd".repeat(32)}), json!({"token":"ef".repeat(32),"preview":true}));
        let (push, mut rx) = push_to(json!({ "private": private, "named": named, "full": full }));
        push.observe("remote~chat", &json!({"type":"assistant_message","text":"secret reply"}), mine);
        push.observe("remote~chat", &json!({"type":"approval_request","kind":"command","requestId":"r1","title":"secret command"}), mine);
        push.observe("remote~chat", &json!({"type":"turn_completed","status":"completed"}), mine);
        for (label, secret, category, request) in
            [("Wants to run a command", "secret command", "APPROVAL", json!("r1")), ("Reply ready", "secret reply", "REPLY", Value::Null)]
        {
            let n = rx.try_recv().unwrap();
            let read = |id: &str| n.payload(id, &n.devices[id]);
            let (private, named, full) = (read("private"), read("named"), read("full"));
            assert_eq!((private["aps"]["alert"]["title"].clone(), private["aps"]["alert"]["body"].clone()), (json!("Crew"), json!(label)));
            assert_eq!((named["aps"]["alert"]["title"].clone(), named["aps"]["alert"]["body"].clone()), (json!("Engineer"), json!(label)));
            assert_eq!((full["aps"]["alert"]["title"].clone(), full["aps"]["alert"]["body"].clone()), (json!("Engineer"), json!(secret)));
            assert!(!private.to_string().contains("Engineer"));
            for quiet in [&private, &named] {
                assert!(!quiet.to_string().contains("secret") && quiet["request"].is_null() && quiet["aps"]["category"] != "APPROVAL");
            }
            assert_eq!((full["aps"]["category"].clone(), full["request"].clone()), (json!(category), request));
            assert_eq!(full["seal"].is_null(), full["request"].is_null());
            assert!(!full.to_string().contains("remote~chat"));
            assert_eq!(full["sessionHash"], private["sessionHash"]);
            assert_ne!(full["aps"]["thread-id"], private["aps"]["thread-id"]);
        }
    }

    #[test]
    fn a_host_that_cannot_confirm_gets_no_buttons() {
        let (push, mut rx) = push_to(json!({ "full": { "token": "ef".repeat(32), "preview": true } }));
        push.observe("old~chat", &json!({"type":"approval_request","kind":"command","requestId":"r1","title":"ls"}), || About { answerable: false, ..mine() });
        let n = rx.try_recv().unwrap();
        let sent = n.payload("full", &n.devices["full"]);
        assert_eq!(sent["aps"]["alert"]["body"], "ls");
        assert!(sent["aps"]["category"].is_null() && sent["request"].is_null() && sent["seal"].is_null());
    }

    #[test]
    fn work_nobody_asked_the_owner_about_stays_quiet_until_it_fails() {
        let (push, mut rx) = push_to(json!({ "phone": "ab".repeat(32) }));
        let others = || about("Nightly", false);
        push.observe("s", &json!({"type":"turn_completed","status":"completed"}), others);
        push.observe("s", &json!({"type":"turn_completed","status":"interrupted"}), mine);
        assert!(rx.try_recv().is_err());
        push.observe("s", &json!({"type":"turn_completed","status":"failed"}), others);
        assert_eq!(rx.try_recv().unwrap().news.label, "Couldn’t finish");
    }

    #[test]
    fn quick_answers_follow_the_owner_to_the_device_he_uses() {
        let (push, mut rx) = push_to(json!({ "phone": "ab".repeat(32) }));
        let quick = |push: &Push| {
            push.observe("s", &json!({"type":"turn_started","at":1_000}), mine);
            push.observe("s", &json!({"type":"turn_completed","status":"completed","at":3_000}), mine);
        };
        quick(&push);
        assert!(rx.try_recv().is_err());
        push.asked("s", true);
        for _ in 0..2 {
            quick(&push);
            assert_eq!(rx.try_recv().unwrap().news.label, "Reply ready", "the owner is still talking from the phone");
        }
        push.asked("s", false);
        quick(&push);
        assert!(rx.try_recv().is_err(), "the owner moved to the desktop");
        assert!(push.turns.lock().unwrap().is_empty());
        push.observe("running", &json!({"type":"turn_started","at":1_000}), mine);
        for n in 0..=TURNS {
            push.asked(&format!("made-up-{n}"), true);
        }
        assert!(push.turns.lock().unwrap().len() <= TURNS);
        push.observe("running", &json!({"type":"turn_completed","status":"completed","at":3_000}), mine);
        assert!(rx.try_recv().is_err(), "a turn under way keeps its start");
    }

    #[test]
    fn devices_saved_by_an_older_yardd_keep_their_privacy() {
        let saved: Devices = serde_json::from_value(json!({ "a": "ab", "b": { "token": "cd" } })).unwrap();
        assert!(saved["a"] == Device::new("ab".into(), false, false) && saved["b"] == Device::new("cd".into(), true, false));
        assert_eq!(serde_json::to_value(&saved).unwrap(), json!({ "a": "ab", "b": { "token": "cd" } }));
        assert_eq!(serde_json::to_value(Device::new("ef".into(), true, true)).unwrap(), json!({ "token": "ef", "preview": true }));
    }

    #[tokio::test]
    async fn push_signs_http2_alerts_without_chat_content_and_retires_invalid_devices() {
        let dir = std::env::temp_dir().join(format!("crew-push-{}", now_nanos()));
        fs::create_dir(&dir).unwrap();
        let path = dir.join("AuthKey_TESTKEY123.p8");
        let key = EcdsaKeyPair::generate_pkcs8(&ECDSA_P256_SHA256_FIXED_SIGNING, &SystemRandom::new()).unwrap();
        fs::write(&path, pem::encode(&pem::Pem::new("PRIVATE KEY", key.as_ref()))).unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o644)).unwrap();
        assert!(Provider::new("TESTTEAM12", &path).is_err());
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).unwrap();
        let mut provider = Provider::new("TESTTEAM12", &path).unwrap();
        let public = provider.key.public_key().as_ref().to_vec();
        let first = provider.bearer(100).unwrap();
        assert_eq!(provider.bearer(200).unwrap(), first);
        assert_ne!(provider.bearer(3000).unwrap(), first);

        let token = "ab".repeat(32);
        let (tx, mut replies) = mpsc::unbounded_channel();
        let router = Router::new().route(
            &format!("/3/device/{token}"),
            post(move |v: Version, h: HeaderMap, Json(payload): Json<Value>| async move {
                let expired = payload["aps"]["alert"]["body"] == "Reply ready";
                tx.send((v, h, payload)).unwrap();
                if expired {
                    StatusCode::GONE
                } else {
                    StatusCode::OK
                }
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let server = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
        let (queue, rx) = mpsc::channel(8);
        let registry = Arc::new(Registry { file: dir.join("devices.json"), devices: Mutex::default() });
        let push = Push { registry: registry.clone(), queue, turns: Mutex::default() };
        let id = "aa405522-8164-47b8-9760-7833d7f2040f";
        push.register(&json!({"registration":id,"token":token})).unwrap();
        let sid = "private-host~session";
        push.observe(sid, &json!({"type":"turn_completed","status":"interrupted"}), || about("private title", true));
        push.observe(sid, &json!({"type":"assistant_message","text":"secret reply"}), || about("private title", true));
        push.observe(sid, &json!({"type":"approval_request","command":"secret command"}), || about("private title", true));
        push.observe(sid, &json!({"type":"turn_completed","status":"completed"}), || about("private title", true));
        push.observe(sid, &json!({"type":"fatal"}), || about("private title", true));
        drop(push);
        tokio::time::timeout(Duration::from_secs(8), provider.run(&url, registry.clone(), rx)).await.unwrap();
        server.abort();
        for body in ["Needs your approval", "Reply ready"] {
            let (version, headers, payload) = replies.try_recv().unwrap();
            assert_eq!(version, Version::HTTP_2);
            assert_eq!(headers["apns-topic"], TOPIC);
            assert_eq!(headers["apns-push-type"], "alert");
            assert_eq!(headers["apns-collapse-id"], payload["sessionHash"].as_str().unwrap());
            let jwt = headers["authorization"].to_str().unwrap().strip_prefix("Bearer ").unwrap();
            let (signed, sig) = jwt.rsplit_once('.').unwrap();
            UnparsedPublicKey::new(&ECDSA_P256_SHA256_FIXED, &public).verify(signed.as_bytes(), &URL_SAFE_NO_PAD.decode(sig).unwrap()).unwrap();
            let (header, claims) = signed.split_once('.').unwrap();
            let decode = |text| serde_json::from_slice::<Value>(&URL_SAFE_NO_PAD.decode(text).unwrap()).unwrap();
            assert_eq!(decode(header), json!({"alg":"ES256","kid":"TESTKEY123"}));
            assert_eq!(decode(claims)["iss"], "TESTTEAM12");
            assert_eq!(payload["aps"]["alert"]["body"], body);
            assert_eq!(payload["registration"], id);
            assert!(!payload.to_string().contains("secret") && !payload.to_string().contains("private-host"));
        }
        assert!(replies.try_recv().is_err());
        assert!(registry.devices.lock().unwrap().is_empty());
        for file in [path, registry.file.clone()] {
            fs::remove_file(file).unwrap();
        }
        fs::remove_dir(dir).unwrap();
    }
}
