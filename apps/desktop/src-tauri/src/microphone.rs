use tauri::Url;

pub fn may_listen(page: &Url, port: u16, server: Option<&Url>) -> bool {
    let this_machine = page.scheme() == "http" && page.host_str() == Some("127.0.0.1") && page.port_or_known_default() == Some(port);
    this_machine || server.is_some_and(|s| s.origin() == page.origin())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(address: &str) -> Url {
        Url::parse(address).unwrap()
    }

    #[test]
    fn only_crews_own_pages_may_listen() {
        let server = url("https://crew.example.com/");
        assert!(may_listen(&url("http://127.0.0.1:47717/#/new"), 47717, None));
        assert!(may_listen(&url("https://crew.example.com/#/s/1"), 47717, Some(&server)));
        for other in ["http://127.0.0.1:5173/", "https://crew.example.com.evil.example/", "http://crew.example.com/", "https://sso.example.com/", "about:blank"]
        {
            assert!(!may_listen(&url(other), 47717, Some(&server)), "{other}");
        }
        assert!(!may_listen(&server, 47717, None));
    }
}
