use serde_json::Value;

pub fn account_in(text: &str) -> Option<&str> {
    text.split("Logged in to github.com account ").nth(1)?.split_whitespace().next()
}
pub fn device_prompt(text: &str) -> Option<(String, String)> {
    let line = |mark: &str| {
        let rest = &text[text.find(mark)? + mark.len()..];
        rest.contains('\n').then(|| rest.lines().next().unwrap_or("").trim().to_string())
    };
    let code = line("one-time code: ")?;
    let url = line("in your web browser: ")?;
    url.starts_with("https://github.com/").then_some((url, code))
}
pub fn author(user: &Value) -> Option<(String, String)> {
    let login = user["login"].as_str()?;
    let name = user["name"].as_str().filter(|n| !n.trim().is_empty()).unwrap_or(login);
    Some((name.to_string(), format!("{}+{login}@users.noreply.github.com", user["id"].as_u64()?)))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn the_link_and_code_come_out_of_ghs_output() {
        let text = "\n! Failed to copy one-time code to clipboard\n  No clipboard utilities available.\n! First copy your one-time code: AB12-CD34\nOpen this URL to continue in your web browser: https://github.com/login/device\n";
        assert_eq!(device_prompt(text), Some(("https://github.com/login/device".into(), "AB12-CD34".into())));
        assert_eq!(device_prompt(text.trim_end()), None, "the link may not be whole yet");
        assert_eq!(device_prompt("! First copy your one-time code: AB12-CD34\n"), None);
    }

    #[test]
    fn the_account_and_the_commit_author() {
        assert_eq!(account_in("github.com\n  ✓ Logged in to github.com account octo (/x/hosts.yml)\n"), Some("octo"));
        assert_eq!(author(&json!({ "id": 7, "login": "octo", "name": "Octo Cat" })), Some(("Octo Cat".into(), "7+octo@users.noreply.github.com".into())));
        assert_eq!(author(&json!({ "id": 7, "login": "octo", "name": null })).unwrap().0, "octo");
    }
}
