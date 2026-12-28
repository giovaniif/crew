use std::collections::{HashMap, HashSet};

use serde_json::{json, Value};

pub const OUTPUT_PREVIEW: usize = 1_000;

const DETAIL_PREVIEW: usize = 4_000;

const PAGE_BYTES: usize = 384 * 1024;

const WHOLE_BYTES: usize = crate::sessions::domain::attachments::WS_MAX_MESSAGE * 3 / 4;

const TOOL_CUTS: [(usize, usize); 3] = [(OUTPUT_PREVIEW, DETAIL_PREVIEW), (200, 1_000), (0, 200)];

const TEXT_CUTS: [usize; 4] = [65_536, 8_192, 1_024, 128];

const CUT: &str = "\n… (cut: this session is too long to load whole)";

pub struct Ask {
    pub turns: usize,
    pub since: Option<usize>,
    pub before: Option<usize>,
}

pub struct Page {
    pub start: usize,
    pub events: Vec<Value>,
    pub continues: bool,
}

pub fn page(events: &[Value], ask: &Ask) -> Page {
    if let Some(since) = ask.since.filter(|since| *since <= events.len()) {
        let fresh = brief(&events[since..]);
        if weight(&fresh) <= PAGE_BYTES {
            return Page { start: since, events: fresh, continues: true };
        }
    }
    let end = ask.before.unwrap_or(events.len()).min(events.len());
    let mut start = end;
    let mut shown = Vec::new();
    let mut bytes = 0;
    for _ in 0..ask.turns.max(1) {
        if start == 0 {
            break;
        }
        let from = events[..start].iter().rposition(opens_turn).unwrap_or(0);
        let turn = brief(&events[from..start]);
        bytes += weight(&turn);
        if bytes > PAGE_BYTES && !shown.is_empty() {
            break;
        }
        shown.push(turn);
        start = from;
    }
    Page { start, events: shown.into_iter().rev().flatten().collect(), continues: false }
}

pub fn fit_whole(mut events: Vec<Value>) -> Vec<Value> {
    for (output, detail) in TOOL_CUTS {
        if sent_bytes(&events) <= WHOLE_BYTES {
            return events;
        }
        for event in &mut events {
            let fields: &[(&str, usize)] = match event["type"].as_str() {
                Some("tool_completed") => &[("output", output)],
                Some("tool_started") => &[("detail", detail), ("input", detail)],
                _ => continue,
            };
            let mut clipped = false;
            for (key, limit) in fields {
                clipped |= event.get_mut(key).is_some_and(|value| cut(value, *limit));
            }
            mark(event, clipped);
        }
    }
    for limit in TEXT_CUTS {
        if sent_bytes(&events) <= WHOLE_BYTES {
            break;
        }
        for event in &mut events {
            let clipped = cut(event, limit);
            mark(event, clipped);
        }
    }
    events
}

fn mark(event: &mut Value, clipped: bool) {
    if clipped {
        event["clipped"] = json!(true);
    }
}

fn cut(value: &mut Value, limit: usize) -> bool {
    match value {
        Value::String(text) if text.len() > limit + CUT.len() => {
            let kept = head(text, limit).unwrap_or_default();
            *text = format!("{kept}{CUT}");
            true
        }
        Value::Array(items) => items.iter_mut().fold(false, |clipped, item| cut(item, limit) | clipped),
        Value::Object(fields) => fields.values_mut().fold(false, |clipped, field| cut(field, limit) | clipped),
        _ => false,
    }
}

fn sent_bytes(events: &[Value]) -> usize {
    events.iter().map(|event| serde_json::to_vec(event).map_or(0, |bytes| bytes.len() + 1)).sum()
}

pub fn opens_turn(event: &Value) -> bool {
    event["type"] == "user_message" && event["steered"] != true
}

pub fn brief_event(event: &Value) -> Value {
    let Some(fields) = event.as_object() else { return event.clone() };
    let mut out = serde_json::Map::new();
    for (key, value) in fields {
        let limit = match (event["type"].as_str(), key.as_str()) {
            (Some("tool_completed"), "output") => OUTPUT_PREVIEW,
            (Some("tool_started"), "detail") => DETAIL_PREVIEW,
            _ => usize::MAX,
        };
        match value.as_str().and_then(|text| head(text, limit)) {
            Some(text) => {
                out.insert(key.clone(), json!(text));
                out.insert("clipped".into(), json!(true));
            }
            None if event["type"] == "file_change" && key == "files" => {
                out.insert(key.clone(), value.as_array().map(|files| files.iter().map(counted).collect()).unwrap_or_default());
            }
            None => {
                out.insert(key.clone(), value.clone());
            }
        }
    }
    Value::Object(out)
}

pub fn output(events: &[Value], seq: Option<usize>, item: &str) -> Option<String> {
    let finished = |e: &&Value| e["type"] == "tool_completed" && e["itemId"] == item;
    let event = seq.and_then(|seq| events.get(seq)).filter(finished).or_else(|| events.iter().rev().find(finished))?;
    Some(event["output"].as_str().unwrap_or_default().to_string())
}

fn brief(events: &[Value]) -> Vec<Value> {
    let mut out: Vec<Value> = Vec::with_capacity(events.len());
    let mut open: HashMap<(bool, &str), usize> = HashMap::new();
    let finished = finished_streams(events);
    for (at, event) in events.iter().enumerate() {
        if opens_turn(event) {
            open.clear();
        }
        let Some(stream) = stream_of(event, "_delta") else {
            out.push(brief_event(event));
            continue;
        };
        match open.get(&stream).copied() {
            None => {
                open.insert(stream, at);
                out.push(event.clone());
            }
            Some(first) => {
                if !finished.contains(&at) {
                    let joined = format!("{}{}", out[first]["text"].as_str().unwrap_or_default(), event["text"].as_str().unwrap_or_default());
                    out[first]["text"] = json!(joined);
                }
                out.push(Value::Null);
            }
        }
    }
    out
}

fn finished_streams(events: &[Value]) -> HashSet<usize> {
    let mut done = HashSet::new();
    let mut ended: HashSet<(bool, &str)> = HashSet::new();
    for (at, event) in events.iter().enumerate().rev() {
        if opens_turn(event) {
            ended.clear();
        } else if let Some(stream) = stream_of(event, "_delta") {
            if ended.contains(&stream) {
                done.insert(at);
            }
        } else if event["text"].as_str().is_some_and(|text| !text.is_empty()) {
            ended.extend(stream_of(event, "_message").or_else(|| stream_of(event, "")));
        }
    }
    done
}

fn stream_of<'a>(event: &'a Value, ending: &str) -> Option<(bool, &'a str)> {
    let kind = event["type"].as_str()?.strip_suffix(ending)?;
    let item = event["itemId"].as_str().unwrap_or_default();
    match kind {
        "assistant" => Some((false, item)),
        "reasoning" => Some((true, item)),
        _ => None,
    }
}

fn head(text: &str, limit: usize) -> Option<&str> {
    if text.len() <= limit {
        return None;
    }
    let mut end = limit;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    Some(&text[..end])
}

fn counted(file: &Value) -> Value {
    let mut out = file.clone();
    let Some(diff) = out.as_object_mut().and_then(|fields| fields.remove("diff")) else { return out };
    let diff = diff.as_str().unwrap_or_default();
    if out["added"].is_null() && out["removed"].is_null() && !diff.is_empty() {
        let count = |mark: char, header: &str| diff.lines().filter(|l| l.starts_with(mark) && !l.starts_with(header)).count();
        out["added"] = json!(count('+', "+++ "));
        out["removed"] = json!(count('-', "--- "));
    }
    out
}

fn weight(events: &[Value]) -> usize {
    events.iter().map(bytes).sum()
}

fn bytes(value: &Value) -> usize {
    match value {
        Value::String(text) => text.len() + 3,
        Value::Array(items) => 2 + items.iter().map(bytes).sum::<usize>(),
        Value::Object(fields) => 2 + fields.iter().map(|(key, value)| key.len() + 4 + bytes(value)).sum::<usize>(),
        _ => 6,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn turn(name: &str) -> Vec<Value> {
        vec![json!({ "type": "user_message", "text": name }), json!({ "type": "assistant_message", "itemId": name, "text": name })]
    }

    fn latest(turns: usize) -> Ask {
        Ask { turns, since: None, before: None }
    }

    #[test]
    fn a_whole_history_is_clipped_until_it_fits_one_websocket_message() {
        let small = [turn("one"), vec![json!({ "type": "tool_completed", "itemId": "t", "output": "short" })]].concat();
        assert_eq!(fit_whole(small.clone()), small, "a history that fits is sent as it is");

        let output = "x".repeat(100_000);
        let detail = "y".repeat(50_000);
        let mut events = Vec::new();
        for i in 0..300 {
            events.push(json!({ "type": "tool_started", "itemId": format!("t{i}"), "title": "Bash", "detail": detail }));
            events.push(json!({ "type": "tool_completed", "itemId": format!("t{i}"), "ok": true, "output": output }));
        }
        events.extend(turn("last"));
        assert!(sent_bytes(&events) > crate::sessions::domain::attachments::WS_MAX_MESSAGE);
        let fitted = fit_whole(events.clone());
        assert_eq!(fitted.len(), events.len(), "every event stays, so the seq numbers still line up");
        assert!(sent_bytes(&fitted) <= WHOLE_BYTES);
        assert_eq!(fitted[1]["output"], format!("{}{CUT}", "x".repeat(OUTPUT_PREVIEW)), "a reader can tell it was cut");
        assert_eq!(fitted[0]["detail"], format!("{}{CUT}", "y".repeat(DETAIL_PREVIEW)));
        assert_eq!((fitted[1]["clipped"].as_bool(), fitted[1]["ok"].as_bool(), fitted[1]["itemId"].as_str()), (Some(true), Some(true), Some("t0")));
        assert_eq!(&fitted[600..], &events[600..]);

        let huge: Vec<Value> = (0..30_000).map(|i| json!({ "type": "tool_completed", "itemId": format!("t{i}"), "output": "z".repeat(2_000) })).collect();
        let fitted = fit_whole(huge);
        assert!(sent_bytes(&fitted) <= WHOLE_BYTES);
        assert_eq!(fitted[0]["output"], format!("{}{CUT}", "z".repeat(200)), "a longer history is clipped further");
    }

    #[test]
    fn text_outside_tool_outputs_is_cut_too_when_it_is_what_does_not_fit() {
        let prompt = "é".repeat(9 * 1024 * 1024);
        let prompts =
            vec![json!({ "type": "user_message", "text": prompt }), json!({ "type": "user_message", "text": prompt }), json!({ "type": "x", "n": 1 })];
        let fitted = fit_whole(prompts.clone());
        assert!(sent_bytes(&prompts) > crate::sessions::domain::attachments::WS_MAX_MESSAGE && sent_bytes(&fitted) <= WHOLE_BYTES);
        assert!(fitted[0]["text"].as_str().unwrap().ends_with(CUT));
        assert_eq!((fitted[0]["type"].as_str(), fitted[2].clone()), (Some("user_message"), prompts[2].clone()));

        let boards: Vec<Value> = (0..40)
            .map(|i| json!({ "type": "tool_started", "itemId": format!("b{i}"), "input": { "nodes": [{ "id": 1, "text": "n".repeat(1_000_000) }] } }))
            .collect();
        let fitted = fit_whole(boards);
        assert!(sent_bytes(&fitted) <= WHOLE_BYTES);
        assert_eq!(fitted[0]["input"]["nodes"][0]["id"], 1, "the input keeps its shape");
        assert_eq!(fitted[0]["clipped"], true);
    }

    #[test]
    fn a_page_holds_whole_turns_and_older_ones_end_where_it_starts() {
        let events = [turn("one"), turn("two"), turn("three")].concat();
        let last = page(&events, &latest(1));
        assert_eq!((last.start, last.events.clone(), last.continues), (4, events[4..].to_vec(), false));
        let older = page(&events, &Ask { turns: 1, since: None, before: Some(last.start) });
        assert_eq!((older.start, older.events), (2, events[2..4].to_vec()));
        assert_eq!(page(&events, &latest(9)).start, 0);
        assert_eq!(page(&[], &latest(9)).events.len(), 0);
    }

    #[test]
    fn a_reader_who_has_the_rest_gets_only_what_is_new() {
        let events = [turn("one"), turn("two")].concat();
        let fresh = page(&events, &Ask { turns: 8, since: Some(3), before: None });
        assert_eq!((fresh.start, fresh.events.len(), fresh.continues), (3, 1, true));
        let nothing = page(&events, &Ask { turns: 8, since: Some(4), before: None });
        assert_eq!((nothing.start, nothing.events.len(), nothing.continues), (4, 0, true));
        let impossible = page(&events, &Ask { turns: 1, since: Some(5), before: None });
        assert_eq!((impossible.start, impossible.continues), (2, false));
    }

    #[test]
    fn a_heavy_page_stops_early_but_never_cuts_its_newest_turn() {
        let big = "x".repeat(PAGE_BYTES);
        let events = [turn("old"), turn(&big), turn("new"), turn(&big)].concat();
        assert_eq!(page(&events, &latest(8)).start, 6);
        assert_eq!(page(&events[..6], &latest(8)).start, 4);
        let far_behind = page(&events, &Ask { turns: 8, since: Some(0), before: None });
        assert_eq!((far_behind.start, far_behind.continues), (6, false));
    }

    #[test]
    fn streamed_text_keeps_its_place_without_its_pieces() {
        let delta = |kind: &str, item: &str, text: &str| json!({ "type": kind, "itemId": item, "text": text });
        let events = vec![
            json!({ "type": "user_message", "text": "go" }),
            delta("reasoning_delta", "r", "hm"),
            delta("reasoning_delta", "r", "m"),
            delta("reasoning", "r", ""),
            delta("assistant_delta", "a", "He"),
            json!({ "type": "tool_started", "itemId": "t" }),
            delta("assistant_delta", "a", "llo"),
            delta("assistant_message", "a", "Hello"),
            delta("assistant_delta", "b", "Still"),
            delta("assistant_delta", "b", " going"),
        ];
        let out = page(&events, &latest(1)).events;
        assert_eq!(out.len(), events.len());
        assert_eq!(out[1]["text"], "hmm");
        assert_eq!(out[2], Value::Null);
        assert_eq!(out[4]["text"], "He");
        assert_eq!(out[6], Value::Null);
        assert_eq!(out[7]["text"], "Hello");
        assert_eq!(out[8]["text"], "Still going");
        assert_eq!(out[9], Value::Null);
    }

    #[test]
    fn long_output_is_previewed_and_kept_for_later() {
        let long = "é".repeat(OUTPUT_PREVIEW);
        let done = json!({ "type": "tool_completed", "itemId": "t", "ok": true, "output": long });
        let brief = brief_event(&done);
        assert_eq!(brief["output"].as_str().unwrap().len(), OUTPUT_PREVIEW);
        assert_eq!((brief["clipped"].clone(), brief["ok"].clone()), (json!(true), json!(true)));
        let short = json!({ "type": "tool_completed", "itemId": "t", "output": "ok" });
        assert_eq!(brief_event(&short), short);
        let events = [short.clone(), done.clone(), json!({ "type": "tool_completed", "itemId": "u", "output": "u" })];
        assert_eq!(output(&events, Some(0), "t").unwrap(), "ok");
        assert_eq!(output(&events, Some(2), "t").unwrap(), long);
        assert_eq!(output(&events, None, "nope"), None);
        let asked = json!({ "type": "approval_request", "detail": "d".repeat(9_000) });
        assert_eq!(brief_event(&asked), asked);
    }

    #[test]
    fn a_change_keeps_its_size_and_loses_its_diff() {
        let change = json!({ "type": "file_change", "files": [
            { "path": "a", "diff": "--- a\n+++ b\n@@\n-old\n+new\n+more\n" },
            { "path": "b", "diff": "+x\n", "added": 7, "removed": 1 },
            { "path": "c", "kind": "delete" },
        ] });
        assert_eq!(
            brief_event(&change)["files"],
            json!([{ "path": "a", "added": 2, "removed": 1 }, { "path": "b", "added": 7, "removed": 1 }, { "path": "c", "kind": "delete" }])
        );
    }
}
