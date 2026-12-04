use std::{
    ffi::OsStr,
    io,
    path::Path,
    process::{Command, Child, Stdio},
};

fn launch_after_exit(open: &Path, _old_pid: u32, bundle: &Path, args: &[&OsStr]) -> io::Result<Child> {
    Command::new(open).arg("-n").arg(bundle).arg("--args").args(args)
        .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null())
        .spawn()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, os::unix::fs::PermissionsExt, time::Duration};

    #[test]
    fn relaunch_waits_for_the_old_process_and_uses_normal_open() {
        let dir = std::env::temp_dir().join(format!("crew-relaunch-test-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let open = dir.join("open");
        let recorded = dir.join("arguments");
        fs::write(&open, "#!/bin/sh\nprintf '%s\\n' \"$@\" > \"$0.arguments\"\n").unwrap();
        fs::set_permissions(&open, fs::Permissions::from_mode(0o700)).unwrap();
        let bundle = dir.join("Crew With Spaces.app");
        let mut old = Command::new("/bin/sh").args(["-c", "sleep 10"]).spawn().unwrap();
        let mut relaunch = launch_after_exit(&open, old.id(), &bundle, &[OsStr::new("an argument")]).unwrap();
        std::thread::sleep(Duration::from_millis(250));
        let early = relaunch.try_wait().unwrap().is_some();
        old.kill().unwrap();
        old.wait().unwrap();
        assert!(relaunch.wait().unwrap().success());
        let written = Path::new(&open).with_extension("arguments");
        fs::rename(written, &recorded).unwrap();
        let args = fs::read_to_string(&recorded).unwrap();
        fs::remove_file(recorded).unwrap();
        fs::remove_file(open).unwrap();
        fs::remove_dir(dir).unwrap();
        assert!(!early, "the old and new copies could both open a window");
        assert_eq!(args, format!("{}\n--args\nan argument\n", bundle.display()));
    }
}
