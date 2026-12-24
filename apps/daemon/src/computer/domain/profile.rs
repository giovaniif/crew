use serde_json::{json, Value};

pub fn without_password_saving(preferences: Option<&str>) -> String {
    let mut all = preferences.and_then(|p| serde_json::from_str::<Value>(p).ok()).filter(Value::is_object).unwrap_or_else(|| json!({}));
    all["credentials_enable_service"] = json!(false);
    if !all["profile"].is_object() {
        all["profile"] = json!({});
    }
    all["profile"]["password_manager_enabled"] = json!(false);
    all.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_browser_profile_never_saves_passwords_and_keeps_its_other_settings() {
        let read = |p: Option<&str>| serde_json::from_str::<Value>(&without_password_saving(p)).unwrap();
        let off = json!({ "credentials_enable_service": false, "profile": { "password_manager_enabled": false } });
        for unusable in [None, Some(""), Some("[]"), Some("{\"profile\":")] {
            assert_eq!(read(unusable), off, "{unusable:?}");
        }
        let used = r#"{"credentials_enable_service":true,"homepage":"https://example.com","profile":{"name":"Me","password_manager_enabled":true}}"#;
        assert_eq!(
            read(Some(used)),
            json!({ "credentials_enable_service": false, "homepage": "https://example.com", "profile": { "name": "Me", "password_manager_enabled": false } })
        );
    }
}
