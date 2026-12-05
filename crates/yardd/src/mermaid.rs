use anyhow::{Context, Result};
use serde_json::{json, Value};
use tokio::sync::mpsc::UnboundedSender;

use crate::state::App;

/// Completed Mermaid fences in a final answer become independently editable.
pub fn publish(app: &App, sid: &str, text: &str) {
    for source in diagrams(text) {
        let kind = source
            .lines()
            .find(|line| !line.trim().is_empty())
            .and_then(|line| line.split_whitespace().next());
        let label = match kind {
            Some("sequenceDiagram") => "Sequence diagram",
            Some("flowchart" | "graph") => "Flowchart",
            Some("stateDiagram" | "stateDiagram-v2") => "State diagram",
            _ => "Mermaid diagram",
        };
        app.emit(sid, json!({
            "type": "artifact",
            "artifact": { "id": app.id("m"), "kind": "mermaid", "title": label, "source": "Chat", "data": { "source": source } },
        }));
    }
}

fn diagrams(text: &str) -> Vec<String> {
    let mut open: Option<(u8, usize, bool)> = None;
    let mut body = Vec::new();
    let mut result = Vec::new();
    for line in text.lines() {
        let rest = line.trim_start_matches(' ');
        let indent = line.len() - rest.len();
        let tick = rest.bytes().next().filter(|b| matches!(b, b'`' | b'~'));
        let fence = tick.map_or(0, |tick| rest.bytes().take_while(|b| *b == tick).count());
        if let Some((marker, min, is_mermaid)) = open {
            if indent <= 3
                && tick == Some(marker)
                && fence >= min
                && rest[fence..].trim().is_empty()
            {
                if is_mermaid && body.iter().any(|line: &&str| !line.trim().is_empty()) {
                    result.push(body.join("\n"));
                }
                body.clear();
                open = None;
            } else if is_mermaid {
                body.push(line);
            }
        } else if indent <= 3 && fence >= 3 {
            let info = rest[fence..].trim_start();
            open = Some((
                tick.unwrap(),
                fence,
                info.split_whitespace()
                    .next()
                    .is_some_and(|lang| lang.eq_ignore_ascii_case("mermaid")),
            ));
        }
    }
    result
}

pub fn to_board(app: &App, direct: &UnboundedSender<String>, msg: &Value) -> Result<()> {
    let sid = msg["sessionId"].as_str().context("missing sessionId")?;
    let id = msg["id"].as_str().context("missing artifact id")?;
    let title = crate::artifacts::title_for(app, sid, id, "mermaid")?;
    let nodes = msg["graph"]["nodes"]
        .as_array()
        .context("missing graph nodes")?;
    let edges = msg["graph"]["edges"]
        .as_array()
        .context("missing graph edges")?;
    anyhow::ensure!(!nodes.is_empty(), "This diagram has no board nodes.");
    anyhow::ensure!(
        nodes.len() <= 200 && edges.len() <= 400,
        "This diagram is too large for a board."
    );
    let bid = app.id("board");
    crate::artifacts::publish(
        app,
        sid,
        json!({
            "id": bid, "kind": "board", "title": title, "source": "Mermaid",
            "summary": format!("{} nodes", nodes.len()),
            "data": { "nodes": nodes, "edges": edges },
        }),
    )?;
    let _ = direct
        .send(json!({"op":"mermaid.board","sessionId":sid,"id":bid,"ref":msg["ref"]}).to_string());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_completed_mermaid_fences_become_artifacts() {
        let source = "Here are examples.\n````txt\n```mermaid\nflowchart TD\n```\n````\n~~~Mermaid\nsequenceDiagram\nA->>B: hi\n~~~\n```mermaid\nunfinished";
        assert_eq!(diagrams(source), ["sequenceDiagram\nA->>B: hi"]);
    }
}
