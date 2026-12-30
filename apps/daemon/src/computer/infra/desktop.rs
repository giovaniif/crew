use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
use std::time::Duration;

use anyhow::{bail, Context, Result};
use serde_json::{json, Value};
use tokio::io::AsyncReadExt;
use tokio::net::UnixStream;
use tokio::process::Command;
use tokio::sync::watch;
use tokio_tungstenite::tungstenite::protocol::WebSocketConfig;

use crate::computer::domain::lease::{Lease, Owner};
use crate::computer::domain::profile::without_password_saving;
use crate::computer::domain::screen::{Act, HEIGHT, WIDTH};
use crate::computer::infra::hands::Hands;
use crate::platform::keys::new_request_id;

pub type Chrome = tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

const NEEDED: [&str; 9] = ["Xvnc", "xkbcomp", "openbox", "tint2", "xdotool", "scrot", "pcmanfm", "xterm", "playwright-mcp"];

pub struct Computer {
    dir: PathBuf,
    base: Mutex<Option<SocketAddr>>,
    starting: tokio::sync::Mutex<()>,
    hands: Hands,
    met: AtomicBool,
    pub(in crate::computer) lease: Mutex<Option<Lease>>,
    pub(in crate::computer) owner: watch::Sender<Owner>,
}

impl Computer {
    pub fn new(data: &Path) -> Computer {
        Computer {
            dir: data.join("computer"),
            base: Mutex::new(None),
            starting: Default::default(),
            hands: Hands::new(&["xdotool"], &["xkbcomp"]),
            met: AtomicBool::new(false),
            lease: Mutex::new(None),
            owner: watch::Sender::new(Owner::default()),
        }
    }

    pub fn set_base(&self, base: Option<SocketAddr>) {
        *self.base.lock().unwrap() = base;
    }

    pub(in crate::computer) fn base(&self) -> Option<SocketAddr> {
        *self.base.lock().unwrap()
    }

    fn profile(&self) -> PathBuf {
        self.dir.join("browser")
    }

    pub(in crate::computer) async fn vnc(&self) -> Result<UnixStream> {
        self.desktop().await?;
        Ok(UnixStream::connect(self.dir.join("vnc")).await?)
    }

    async fn desktop(&self) -> Result<String> {
        let _one = self.starting.lock().await;
        let (socket, saved) = (self.dir.join("vnc"), self.dir.join("display"));
        if let (Ok(display), Ok(_)) = (std::fs::read_to_string(&saved), UnixStream::connect(&socket).await) {
            if !self.met.swap(true, Ordering::Relaxed) {
                self.hands.begin(&display).await?;
            }
            return Ok(display);
        }
        if let Some(missing) = missing().first() {
            bail!("The computer needs `{missing}`, which is not installed on this machine");
        }
        std::fs::create_dir_all(&self.dir)?;
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&self.dir, std::fs::Permissions::from_mode(0o700))?;
        }
        let _ = std::fs::remove_file(&socket);
        let _ = std::fs::remove_file(&saved);
        let display = start_screen(&socket).await?;
        self.stop_saving_passwords()?;
        self.hands.begin(&display).await?;
        self.launch("openbox", &[], &display)?;
        std::fs::write(self.dir.join("panel"), self.panel()?)?;
        self.launch("tint2", &["-c".into(), self.dir.join("panel").display().to_string()], &display)?;
        std::fs::write(&saved, &display)?;
        self.met.store(true, Ordering::Relaxed);
        Ok(display)
    }

    fn stop_saving_passwords(&self) -> Result<()> {
        let folder = self.profile().join("Default");
        std::fs::create_dir_all(&folder)?;
        let file = folder.join("Preferences");
        let before = std::fs::read_to_string(&file).ok();
        std::fs::write(&file, without_password_saving(before.as_deref())).context("Could not prepare the computer's browser")
    }

    fn launch(&self, program: &str, args: &[String], display: &str) -> Result<()> {
        let mut child = Command::new(program)
            .args(args)
            .env("DISPLAY", display)
            .current_dir(std::env::var("HOME").unwrap_or_else(|_| "/".into()))
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .with_context(|| format!("Could not start {program}"))?;
        tokio::spawn(async move { child.wait().await });
        Ok(())
    }

    fn panel(&self) -> Result<String> {
        let mut items = String::new();
        for (app, name, icon) in [
            ("browser", "Browser", "chromium"),
            ("files", "Files", "/usr/share/icons/Adwaita/scalable/places/folder.svg"),
            ("terminal", "Terminal", "/usr/share/icons/hicolor/48x48/apps/xterm-color.png"),
        ] {
            let (program, args) = self.app(app)?;
            let exec: Vec<String> = std::iter::once(program).chain(args).map(|a| format!("\"{a}\"")).collect();
            let file = self.dir.join(format!("{app}.desktop"));
            std::fs::write(&file, format!("[Desktop Entry]\nType=Application\nName={name}\nIcon={icon}\nExec={}\n", exec.join(" ")))?;
            items.push_str(&format!("launcher_item_app = {}\n", file.display()));
        }
        Ok(format!(
            "panel_items = LT\npanel_size = 100% 36\npanel_position = bottom center horizontal\npanel_padding = 6 2 6\nwm_menu = 1\nstrut_policy = follow_size\n\
             launcher_icon_size = 26\nlauncher_padding = 4 2 8\nlauncher_tooltip = 1\n{items}\
             taskbar_mode = single_desktop\ntask_text = 1\ntask_icon = 1\ntask_maximum_size = 180 32\ntask_padding = 6 2 6\ntask_font_color = #ffffff 100\n"
        ))
    }

    fn app(&self, app: &str) -> Result<(String, Vec<String>)> {
        Ok(match app {
            "browser" => {
                let mut args = vec![
                    format!("--user-data-dir={}", self.profile().display()),
                    "--remote-debugging-port=0".into(),
                    "--no-first-run".into(),
                    "--no-default-browser-check".into(),
                    "--password-store=basic".into(),
                    "--start-maximized".into(),
                ];
                args.extend(std::env::var("YARD_BROWSER_ARGS").unwrap_or_default().split_whitespace().map(String::from));
                (chromium().context("No browser is installed on this machine")?.display().to_string(), args)
            }
            "files" => ("pcmanfm".into(), vec![]),
            "terminal" => ("xterm".into(), ["-fa", "Monospace", "-fs", "11"].map(String::from).to_vec()),
            _ => bail!("no app `{app}`: browser, files or terminal"),
        })
    }

    pub(in crate::computer) async fn browser(&self) -> Result<Chrome> {
        let display = self.desktop().await?;
        let _one = self.starting.lock().await;
        if let Ok(chrome) = self.dial().await {
            return Ok(chrome);
        }
        for stale in ["DevToolsActivePort", "SingletonLock", "SingletonCookie", "SingletonSocket"] {
            let _ = std::fs::remove_file(self.profile().join(stale));
        }
        self.stop_saving_passwords()?;
        let (program, args) = self.app("browser")?;
        self.launch(&program, &args, &display)?;
        for _ in 0..200 {
            tokio::time::sleep(Duration::from_millis(100)).await;
            if let Ok(chrome) = self.dial().await {
                return Ok(chrome);
            }
        }
        bail!("The browser did not start within 20 s")
    }

    async fn dial(&self) -> Result<Chrome> {
        let text = std::fs::read_to_string(self.profile().join("DevToolsActivePort"))?;
        let (port, path) = text.trim().split_once('\n').context("no DevTools address yet")?;
        let port: u16 = port.trim().parse()?;
        let unlimited = WebSocketConfig { max_message_size: None, max_frame_size: None, ..Default::default() };
        let url = format!("ws://127.0.0.1:{port}{}", path.trim());
        let dial = tokio_tungstenite::connect_async_with_config(url, Some(unlimited), true);
        Ok(tokio::time::timeout(Duration::from_secs(5), dial).await??.0)
    }

    pub(in crate::computer) async fn open(&self, app: &str) -> Result<()> {
        let display = self.desktop().await?;
        let (program, args) = self.app(app)?;
        self.launch(&program, &args, &display)?;
        tokio::time::sleep(Duration::from_secs(1)).await;
        Ok(())
    }

    pub(in crate::computer) async fn act(&self, act: Act) -> Result<()> {
        let display = self.desktop().await?;
        self.hands.act(&display, act).await?;
        tokio::time::sleep(Duration::from_millis(600)).await;
        Ok(())
    }

    pub(in crate::computer) async fn settled(&self) {
        self.hands.settled().await;
    }

    pub(in crate::computer) async fn picture(&self) -> Result<Vec<u8>> {
        let display = self.desktop().await?;
        let shot = Shot(self.dir.join(format!("shot-{}.jpg", new_request_id())));
        run(Command::new("scrot").args(["--pointer", "--overwrite", "--quality", "80"]).arg(&shot.0).env("DISPLAY", &display)).await?;
        Ok(std::fs::read(&shot.0)?)
    }
}

struct Shot(PathBuf);

impl Drop for Shot {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

async fn start_screen(socket: &Path) -> Result<String> {
    let mut x = Command::new("Xvnc");
    x.args(["-displayfd", "1", "-geometry", &format!("{WIDTH}x{HEIGHT}"), "-depth", "24", "-nolisten", "tcp"])
        .args(["-rfbport", "-1", "-rfbunixmode", "0600", "-SecurityTypes", "None", "-AlwaysShared", "-AcceptSetDesktopSize=0"])
        .arg("-UseBlacklist=0")
        .arg("-rfbunixpath")
        .arg(socket)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    let mut child = x.spawn().context("Could not start the computer's screen")?;
    let mut out = child.stdout.take().context("Xvnc stdout")?;
    let mut number = String::new();
    let told = async {
        let mut byte = [0u8; 1];
        while out.read(&mut byte).await? == 1 && byte[0] != b'\n' {
            number.push(byte[0] as char);
        }
        anyhow::Ok(())
    };
    let _ = tokio::time::timeout(Duration::from_secs(15), told).await;
    if number.is_empty() {
        let _ = child.kill().await;
        bail!("The computer's screen did not start");
    }
    tokio::spawn(async move { child.wait().await });
    Ok(format!(":{number}"))
}

pub fn on_path(name: &str) -> Option<PathBuf> {
    std::env::split_paths(&std::env::var_os("PATH")?).map(|dir| dir.join(name)).find(|p| p.is_file())
}

fn chromium() -> Option<PathBuf> {
    if let Some(set) = std::env::var_os("YARD_BROWSER").filter(|v| !v.is_empty()) {
        return Some(PathBuf::from(set)).filter(|p| p.is_file());
    }
    ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable"].into_iter().find_map(on_path)
}

pub fn missing() -> Vec<&'static str> {
    let mut missing: Vec<&str> = NEEDED.into_iter().filter(|p| on_path(p).is_none()).collect();
    if chromium().is_none() {
        missing.push("chromium");
    }
    missing
}

pub fn status() -> Value {
    json!({ "missing": missing() })
}

async fn run(cmd: &mut Command) -> Result<()> {
    let out =
        tokio::time::timeout(Duration::from_secs(45), cmd.stdin(Stdio::null()).kill_on_drop(true).output()).await.context("the computer did not answer")??;
    if !out.status.success() {
        bail!("{}", String::from_utf8_lossy(&out.stderr).trim());
    }
    Ok(())
}
