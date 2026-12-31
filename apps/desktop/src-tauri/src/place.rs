use std::{fs, io, path::Path};

use serde_json::{json, Value};
use tauri::Url;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Place {
    ThisPc,
    Server(Url),
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Saved {
    pub place: Option<Place>,
    pub installed_by: Option<String>,
}

pub fn server(typed: &str) -> Result<Url, String> {
    let typed = typed.trim();
    if typed.is_empty() {
        return Err("Type the address of your Crew server.".into());
    }
    let full = if typed.contains("://") { typed.to_string() } else { format!("https://{typed}") };
    let url = Url::parse(&full).map_err(|_| format!("{typed} is not an address."))?;
    if !matches!(url.scheme(), "https" | "http") || url.host_str().is_none() {
        return Err("The address must start with https:// or http://.".into());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("Leave the user name and password out of the address.".into());
    }
    Url::parse(&url.origin().ascii_serialization()).map_err(|e| e.to_string())
}

pub fn load(file: &Path) -> Saved {
    let saved: Value = fs::read_to_string(file).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    let place = match saved["place"].as_str() {
        Some("this-pc") => Some(Place::ThisPc),
        Some("server") => saved["url"].as_str().and_then(|u| server(u).ok()).map(Place::Server),
        _ => None,
    };
    Saved { place, installed_by: saved["installedBy"].as_str().map(str::to_string) }
}

pub fn save(file: &Path, saved: &Saved) -> io::Result<()> {
    let (place, url) = match &saved.place {
        None => (None, None),
        Some(Place::ThisPc) => (Some("this-pc"), None),
        Some(Place::Server(url)) => (Some("server"), Some(url.as_str())),
    };
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir)?;
    }
    fs::write(file, json!({ "place": place, "url": url, "installedBy": saved.installed_by }).to_string())
}

pub fn distribution(listed: &str) -> Option<String> {
    listed
        .lines()
        .map(|l| l.trim_matches(|c: char| c.is_whitespace() || c == '\0' || c == '\u{feff}'))
        .find(|l| !l.is_empty() && !l.starts_with("docker-desktop") && !l.starts_with("rancher-desktop"))
        .map(str::to_string)
}

pub fn version_of(health: &str) -> Option<&str> {
    health.split_whitespace().nth(1)
}

pub fn is_older(running: &str, app: &str) -> bool {
    let parts = |v: &str| v.split('.').map(|p| p.parse::<u64>().unwrap_or(0)).collect::<Vec<_>>();
    parts(running) < parts(app)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_address_becomes_the_servers_origin() {
        assert_eq!(server(" crew.example.com ").unwrap().as_str(), "https://crew.example.com/");
        assert_eq!(server("https://crew.example.com/#/s/1").unwrap().as_str(), "https://crew.example.com/");
        assert_eq!(server("http://100.64.0.1:47717").unwrap().as_str(), "http://100.64.0.1:47717/");
        for bad in ["", "file:///C:/x", "javascript:alert(1)", "https://me:pw@crew.example.com", "https://"] {
            assert!(server(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn the_choice_is_kept_and_a_broken_file_asks_again() {
        let file = std::env::temp_dir().join(format!("crew-place-{}", std::process::id())).join("place.json");
        assert_eq!(load(&file), Saved::default());
        for place in [Place::ThisPc, Place::Server(server("crew.example.com").unwrap())] {
            let saved = Saved { place: Some(place), installed_by: Some("1.2.3".into()) };
            save(&file, &saved).unwrap();
            assert_eq!(load(&file), saved);
        }
        fs::write(&file, "{").unwrap();
        assert_eq!(load(&file), Saved::default());
        fs::remove_dir_all(file.parent().unwrap()).unwrap();
    }

    #[test]
    fn the_first_real_linux_is_used() {
        assert_eq!(distribution("docker-desktop\r\nUbuntu-24.04\r\nDebian\r\n").as_deref(), Some("Ubuntu-24.04"));
        assert_eq!(distribution("docker-desktop\r\ndocker-desktop-data\r\n"), None);
        assert_eq!(distribution(""), None);
    }

    #[test]
    fn versions_compare_by_number() {
        assert_eq!(version_of("yardd 0.36.9 abc"), Some("0.36.9"));
        assert!(is_older("0.36.9", "0.36.10"));
        assert!(!is_older("0.36.10", "0.36.10") && !is_older("0.37.0", "0.36.10"));
    }
}
