use std::path::{Path, PathBuf};
use std::process::Stdio;

use anyhow::{Context, Result};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

const INSTALL: &str = include_str!("../../../../../scripts/install-computer.sh");

pub fn on_path(name: &str) -> Option<PathBuf> {
    std::env::split_paths(&std::env::var_os("PATH")?).map(|dir| dir.join(name)).find(|p| p.is_file())
}

fn dir() -> PathBuf {
    std::env::var_os("YARD_COMPUTER_DIR")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::var_os("HOME").map(PathBuf::from).unwrap_or_else(|| "/".into()).join(".local/share/crew/computer"))
}

pub fn playwright() -> Option<PathBuf> {
    Some(dir().join("bin/playwright-mcp")).filter(|p| p.is_file()).or_else(|| on_path("playwright-mcp"))
}

fn is_snap(program: &Path) -> bool {
    program.starts_with("/snap")
        || program.canonicalize().is_ok_and(|real| real.starts_with("/snap") || real.ends_with("snap"))
        || (program.ends_with("chromium-browser") && Path::new("/snap/bin/chromium").exists())
}

pub fn chromium() -> Option<PathBuf> {
    if let Some(set) = std::env::var_os("YARD_BROWSER").filter(|v| !v.is_empty()) {
        return Some(PathBuf::from(set)).filter(|p| p.is_file());
    }
    ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable"].into_iter().filter_map(on_path).find(|p| !is_snap(p))
}

pub async fn install(mut told: impl FnMut(String)) -> Result<bool> {
    let dir = dir();
    std::fs::create_dir_all(&dir).with_context(|| format!("Could not create {}", dir.display()))?;
    let script = dir.join("install.sh");
    std::fs::write(&script, INSTALL).with_context(|| format!("Could not write {}", script.display()))?;
    let mut child = Command::new("bash")
        .args(["-c", "exec bash \"$0\" 2>&1"])
        .arg(&script)
        .env("YARD_COMPUTER_DIR", &dir)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .spawn()
        .context("Could not start the setup")?;
    let mut lines = BufReader::new(child.stdout.take().context("setup stdout")?).split(b'\n');
    while let Some(line) = lines.next_segment().await? {
        told(String::from_utf8_lossy(&line).trim_end().chars().take(500).collect());
    }
    Ok(child.wait().await?.success())
}
