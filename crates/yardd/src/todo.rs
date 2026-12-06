//! Normalize the harnesses' full plan snapshots into the session's one todo artifact.
use serde_json::{json, Value};
use std::collections::HashMap;

use crate::state::App;

pub fn publish(app: &App, sid: &str, source: &str, entries: &Value) {
    let Some(entries) = entries.as_array() else {
        return;
    };
    let mut occurrences = HashMap::new();
    let items: Vec<Value> = entries
        .iter()
        .filter_map(|entry| {
            let text = entry["step"]
                .as_str()
                .or_else(|| entry["content"].as_str())?
                .trim();
            let status = match entry["status"].as_str()? {
                "pending" => "pending",
                "inProgress" | "in_progress" => "in_progress",
                "completed" => "done",
                "blocked" => "blocked",
                _ => return None,
            };
            if text.is_empty() {
                return None;
            }
            let occurrence = occurrences.entry(text).or_insert(0);
            let id = format!("{}:{text}", *occurrence);
            *occurrence += 1;
            let mut item = json!({ "id": id, "text": text, "status": status });
            if let Some(detail) = entry["reason"].as_str().or_else(|| {
                entry["activeForm"]
                    .as_str()
                    .filter(|_| status == "in_progress")
            }) {
                item["detail"] = json!(detail);
            }
            Some(item)
        })
        .collect();
    let draft = json!({
        "id": "plan", "kind": "todo", "title": "Plan", "source": source,
        "summary": summary(&items), "data": { "items": items, "engineItems": items },
    });
    if let Err(error) = crate::artifacts::publish_with(app, sid, draft, reconcile) {
        eprintln!("yardd: cannot save plan for {sid}: {error:#}");
    }
}

fn summary(items: &[Value]) -> String {
    let done = items.iter().filter(|item| item["status"] == "done").count();
    format!("{done} of {}", items.len())
}

/// While an owner edit waits, apply it over the next engine snapshot too.
fn reconcile(previous: &Value, next: &mut Value) {
    let (Some(edited), Some(base), Some(incoming)) = (
        previous["data"]["items"].as_array(),
        previous["data"]["engineItems"].as_array(),
        next["data"]["engineItems"].as_array(),
    ) else {
        return;
    };
    let find = |list: &[Value], id: &Value| list.iter().position(|item| item["id"] == *id);
    let mut items = Vec::new();
    for item in edited {
        let id = &item["id"];
        let old = find(base, id).map(|i| &base[i]);
        let new = find(incoming, id).map(|i| &incoming[i]);
        match (old, new) {
            (None, _) => items.push(item.clone()),
            (Some(old), None) if item != old => items.push(item.clone()),
            (Some(old), Some(new)) => {
                let mut result = new.clone();
                for key in ["text", "status", "detail", "user"] {
                    if item[key] != old[key] {
                        result[key] = item[key].clone();
                    }
                }
                items.push(result);
            }
            _ => {}
        }
    }
    // A snapshot in the same turn can introduce more steps.
    items.extend(
        incoming
            .iter()
            .filter(|item| find(base, &item["id"]).is_none() && find(edited, &item["id"]).is_none())
            .cloned(),
    );
    next["summary"] = json!(summary(&items));
    next["data"]["items"] = json!(items);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn waiting_edits_follow_a_fresh_engine_snapshot() {
        let a = json!({"id":"a","status":"pending"});
        let b = json!({"id":"b","status":"pending"});
        let c = json!({"id":"c","status":"pending","user":true});
        let checked_b = json!({"id":"b","status":"done","user":true});
        let previous = json!({"data":{"engineItems":[a, b],"items":[checked_b, a, c]}});
        let next_a = json!({"id":"a","status":"done"});
        let new = json!({"id":"new","status":"pending"});
        let mut next = json!({"data":{"engineItems":[next_a, b, new],"items":[next_a, b, new]}});
        reconcile(&previous, &mut next);
        assert_eq!(next["data"]["items"], json!([checked_b, next_a, c, new]));
        assert_eq!(next["summary"], "2 of 4");
    }
}
