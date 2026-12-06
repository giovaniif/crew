//! One desktop window per local service, even across a bundle replacement.

use std::{
    fs::{self, File, OpenOptions, TryLockError},
    io,
    path::Path,
};

pub fn acquire(directory: &Path, port: u16) -> io::Result<Option<File>> {
    fs::create_dir_all(directory)?;
    // The bundle changes on update. The lock has to stay at the same path
    // for the old process, its replacement, and copies launched by the Dock.
    // Leave the file in place so contenders always lock the same inode.
    let file = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(false)
        .open(directory.join(format!("window-{port}.lock")))?;
    match file.try_lock() {
        Ok(()) => Ok(Some(file)),
        Err(TryLockError::WouldBlock) => Ok(None),
        Err(TryLockError::Error(error)) => Err(error),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_window_per_port_until_its_process_exits() {
        let directory = std::env::temp_dir().join(format!("crew-instance-test-{}", std::process::id()));
        let current = acquire(&directory, 49152).unwrap().unwrap();
        assert!(acquire(&directory, 49152).unwrap().is_none());
        assert!(acquire(&directory, 49153).unwrap().is_some());

        drop(current);
        assert!(acquire(&directory, 49152).unwrap().is_some());
        fs::remove_dir_all(directory).unwrap();
    }
}
