//! Read and replace a UTF-8 Markdown file beneath a session's working directory.
use std::{
    collections::hash_map::DefaultHasher,
    ffi::CString,
    fs::{self, File},
    hash::{Hash, Hasher},
    io::{Read, Write},
    os::{
        fd::{AsRawFd, FromRawFd},
        unix::{ffi::OsStrExt, fs::MetadataExt},
    },
    path::{Component, Path},
    sync::Mutex,
};

use anyhow::{Context, Result};
use serde_json::{json, Value};
use tokio::sync::mpsc::UnboundedSender;

use crate::state::App;

const MAX_BYTES: usize = 1024 * 1024;
static WRITES: Mutex<()> = Mutex::new(());

fn open_at(dir: &File, name: &CString, flags: libc::c_int) -> Result<File> {
    // The directory fd stays open during the call and the owned fd is closed by File.
    let fd = unsafe {
        libc::openat(
            dir.as_raw_fd(),
            name.as_ptr(),
            flags | libc::O_CLOEXEC | libc::O_NOFOLLOW,
            0o600,
        )
    };
    if fd < 0 {
        return Err(std::io::Error::last_os_error())
            .context("could not open the Markdown file or folder");
    }
    Ok(unsafe { File::from_raw_fd(fd) })
}

fn target(cwd: &Path, requested: &Path) -> Result<(File, CString)> {
    let root = fs::canonicalize(cwd).context("the session folder is unavailable")?;
    let relative = if requested.is_absolute() {
        requested
            .strip_prefix(cwd)
            .or_else(|_| requested.strip_prefix(&root))
            .context("Markdown editing stays inside the session folder")?
    } else {
        requested
    };
    let ext = relative
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default();
    anyhow::ensure!(
        ext.eq_ignore_ascii_case("md") || ext.eq_ignore_ascii_case("markdown"),
        "only Markdown files can be edited here"
    );
    let mut parts = relative.components().peekable();
    let mut dir = File::open(root).context("could not open the session folder")?;
    while let Some(part) = parts.next() {
        let name = match part {
            Component::CurDir => continue,
            Component::Normal(name) => {
                CString::new(name.as_bytes()).context("invalid Markdown path")?
            }
            _ => anyhow::bail!("Markdown editing stays inside the session folder"),
        };
        if parts.peek().is_none() {
            return Ok((dir, name));
        }
        dir = open_at(&dir, &name, libc::O_RDONLY | libc::O_DIRECTORY)?;
    }
    anyhow::bail!("missing Markdown path")
}

fn read(dir: &File, name: &CString) -> Result<(String, fs::Metadata)> {
    let file = open_at(dir, name, libc::O_RDONLY | libc::O_NONBLOCK)?;
    let meta = file.metadata()?;
    anyhow::ensure!(
        meta.is_file() && meta.nlink() == 1,
        "Markdown must be a regular file in the session folder"
    );
    anyhow::ensure!(
        meta.len() <= MAX_BYTES as u64,
        "Markdown editing supports files up to 1 MiB"
    );
    let mut text = String::new();
    file.take((MAX_BYTES + 1) as u64)
        .read_to_string(&mut text)
        .context("Markdown must be UTF-8 text")?;
    anyhow::ensure!(
        text.len() <= MAX_BYTES && !text.contains('\0'),
        "invalid Markdown text"
    );
    Ok((text, meta))
}

fn write(app: &App, dir: &File, name: &CString, base: &str, text: &str) -> Result<()> {
    anyhow::ensure!(
        text.len() <= MAX_BYTES && !text.contains('\0'),
        "invalid Markdown text"
    );
    let _lock = WRITES.lock().unwrap();
    let (on_disk, meta) = read(dir, name)?;
    anyhow::ensure!(
        on_disk == base,
        "The file changed on disk. Reload it before saving."
    );
    if on_disk == text {
        return Ok(());
    }
    let tmp = CString::new(format!(".{}.tmp", app.id("crew-markdown-")))?;
    let mut output = open_at(dir, &tmp, libc::O_WRONLY | libc::O_CREAT | libc::O_EXCL)?;
    let replace = (|| {
        output.write_all(text.as_bytes())?;
        output.set_permissions(meta.permissions())?;
        output.sync_all()?;
        let (current, stat) = read(dir, name)?;
        anyhow::ensure!(
            current == base && stat.ino() == meta.ino() && stat.dev() == meta.dev(),
            "The file changed on disk. Reload it before saving."
        );
        // Both entries are resolved against the same held folder. Replacing a
        // link never follows it.
        let fd = dir.as_raw_fd();
        let result = unsafe { libc::renameat(fd, tmp.as_ptr(), fd, name.as_ptr()) };
        if result != 0 {
            return Err(std::io::Error::last_os_error())
                .context("could not replace the Markdown file");
        }
        Ok(())
    })();
    if replace.is_err() {
        unsafe { libc::unlinkat(dir.as_raw_fd(), tmp.as_ptr(), 0) };
    }
    replace
}

fn file_id(path: &Path) -> String {
    let mut hash = DefaultHasher::new();
    path.hash(&mut hash);
    format!("md-{:x}", hash.finish())
}

fn announce(app: &App, sid: &str, cwd: &Path, path: &Path, id: &str, text: &str) -> Result<()> {
    let title = path
        .file_name()
        .context("missing Markdown file name")?
        .to_string_lossy();
    let preview: String = text.chars().take(400).collect();
    crate::artifacts::publish(
        app,
        sid,
        json!({
            "id": id, "kind": "markdown", "title": title, "source": "File",
            "summary": path.to_string_lossy(), "data": { "path": cwd.join(path).to_string_lossy(), "preview": preview },
        }),
    )
}

pub fn handle(app: &App, direct: &UnboundedSender<String>, msg: &Value) -> Result<()> {
    let sid = msg["sessionId"].as_str().context("missing sessionId")?;
    let path = msg["path"].as_str().context("missing Markdown path")?;
    let meta = app.meta(sid).context("no such session")?;
    let cwd = Path::new(&meta.cwd);
    let resolved;
    let path = if msg["op"] == "markdown.open" {
        resolved = crate::files::resolve(path, cwd, cwd)?;
        let relative = resolved
            .strip_prefix(cwd)
            .context("Markdown editing stays inside the session folder")?;
        // Normalize the lexical path before deriving the card's stable id.
        relative.components().collect::<std::path::PathBuf>()
    } else {
        let requested = Path::new(path);
        requested
            .strip_prefix(cwd)
            .unwrap_or(requested)
            .components()
            .collect()
    };
    let (dir, name) = target(cwd, &path)?;
    let mut reply = match msg["op"].as_str() {
        Some("markdown.open") => {
            let id = file_id(&path);
            let (text, _) = read(&dir, &name)?;
            if crate::artifacts::title_for(app, sid, &id, "markdown").is_err() {
                announce(app, sid, cwd, &path, &id, &text)?;
            }
            json!({ "op": "markdown.opened", "id": id })
        }
        Some("markdown.get") => json!({ "op": "markdown.data", "text": read(&dir, &name)?.0 }),
        Some("markdown.save") => {
            let base = msg["base"]
                .as_str()
                .context("missing previous Markdown text")?;
            let text = msg["text"].as_str().context("missing Markdown text")?;
            write(app, &dir, &name, base, text)?;
            let id = file_id(&path);
            if crate::artifacts::title_for(app, sid, &id, "markdown").is_ok() {
                if let Err(error) = announce(app, sid, cwd, &path, &id, text) {
                    eprintln!(
                        "yardd: Markdown saved but its Canvas card could not be updated: {error:#}"
                    );
                }
            }
            json!({ "op": "markdown.saved" })
        }
        _ => anyhow::bail!("unknown Markdown op"),
    };
    reply["sessionId"] = json!(sid);
    reply["ref"] = msg["ref"].clone();
    let _ = direct.send(reply.to_string());
    Ok(())
}
