use std::sync::OnceLock;

use ring::digest::{digest, SHA256};
use sysinfo::System;

pub fn local_name() -> &'static str {
    static NAME: OnceLock<String> = OnceLock::new();
    NAME.get_or_init(|| {
        if let Some(name) = std::env::var("YARD_HOST_NAME").ok().map(|n| n.trim().to_string()).filter(|n| !n.is_empty()) {
            return name;
        }
        if cfg!(target_os = "macos") {
            return "This Mac".to_string();
        }
        System::host_name().filter(|n| !n.is_empty()).unwrap_or_else(|| "This machine".to_string())
    })
}

pub fn yard_id(hub: &str) -> String {
    digest(&SHA256, format!("yard:{hub}").as_bytes()).as_ref()[..16].iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_yard_id_is_stable_and_does_not_give_the_hub_id_away() {
        let id = super::yard_id("0123456789abcdef0123456789abcdef");
        assert_eq!(id, super::yard_id("0123456789abcdef0123456789abcdef"));
        assert!(id.len() == 32 && id != super::yard_id("other") && !id.contains("0123456789abcdef"));
    }
}
