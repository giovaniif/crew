#[derive(Clone, Debug, PartialEq)]
pub struct Proxy {
    command: String,
    user: String,
}

impl Proxy {
    pub fn in_ssh_config(config: &str) -> Option<Proxy> {
        let value = |key: &str| config.lines().filter_map(|line| line.split_once(' ')).find(|(k, _)| k.eq_ignore_ascii_case(key)).map(|(_, v)| v.trim());
        let command = value("proxycommand").filter(|c| !c.eq_ignore_ascii_case("none"))?;
        if value("proxyusefdpass") == Some("yes") {
            return None;
        }
        let proxy = Proxy { command: command.to_string(), user: value("user").unwrap_or_default().to_string() };
        let command = proxy.command_for("a.example", 443)?;
        let goes_anywhere = command != proxy.command_for("b.example", 443)? && command != proxy.command_for("a.example", 22)?;
        goes_anywhere.then_some(proxy)
    }

    pub fn command_for(&self, host: &str, port: u16) -> Option<String> {
        if !plain(host, ".-:") {
            return None;
        }
        let mut command = String::new();
        let mut rest = self.command.chars();
        while let Some(c) = rest.next() {
            if c != '%' {
                command.push(c);
                continue;
            }
            match rest.next()? {
                '%' => command.push('%'),
                'h' | 'n' => command.push_str(host),
                'p' => command.push_str(&port.to_string()),
                'r' if plain(&self.user, ".-_") => command.push_str(&self.user),
                _ => return None,
            }
        }
        Some(command)
    }
}

fn plain(word: &str, marks: &str) -> bool {
    !word.is_empty() && !word.starts_with('-') && word.chars().all(|c| c.is_ascii_alphanumeric() || marks.contains(c))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn config(command: &str) -> String {
        format!("user me\nhostname 100.1.2.3\nport 22\nproxyusefdpass no\nproxycommand {command}\n")
    }

    #[test]
    fn the_proxy_ssh_uses_reaches_the_address_too() {
        let proxy = Proxy::in_ssh_config(&config("/usr/bin/nc -X 5 -x 127.0.0.1:1055 %h %p")).unwrap();
        assert_eq!(proxy.command_for("crew.example.ts.net", 443).unwrap(), "/usr/bin/nc -X 5 -x 127.0.0.1:1055 crew.example.ts.net 443");
        let proxy = Proxy::in_ssh_config(&config("connect --as %r --rate 5%% [%n]:%p")).unwrap();
        assert_eq!(proxy.command_for("fd7a::1", 8443).unwrap(), "connect --as me --rate 5% [fd7a::1]:8443");
    }

    #[test]
    fn a_config_without_a_usable_proxy_has_none() {
        assert_eq!(Proxy::in_ssh_config("user me\nhostname box\nproxyusefdpass no\n"), None);
        assert_eq!(Proxy::in_ssh_config(&config("none")), None);
        assert_eq!(Proxy::in_ssh_config(&config("ssh gate nc box 22")), None, "it only ever reaches one place");
        assert_eq!(Proxy::in_ssh_config(&config("nc %h 22")), None, "it only ever reaches one port");
        assert_eq!(Proxy::in_ssh_config(&config("nc %h %p %C")), None);
        assert_eq!(Proxy::in_ssh_config(&config("nc %h %p").replace("fdpass no", "fdpass yes")), None);
    }

    #[test]
    fn a_user_name_never_becomes_shell() {
        for user in ["$(id)", "a;b", "a b", "-oops", "`id`"] {
            let config = config("nc -u %r %h %p").replace("user me", &format!("user {user}"));
            assert_eq!(Proxy::in_ssh_config(&config), None, "{user}");
        }
    }

    #[test]
    fn a_host_name_never_becomes_shell() {
        let proxy = Proxy::in_ssh_config(&config("nc %h %p")).unwrap();
        for host in ["", "-oops", "a;touch x", "$(id)", "`id`", "a b", "a|b", "a'b", "a\nb", "a&b", "ä"] {
            assert_eq!(proxy.command_for(host, 443), None, "{host}");
        }
    }
}
