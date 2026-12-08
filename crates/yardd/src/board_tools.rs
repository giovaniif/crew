//! MCP descriptions and argument types for the session's architecture boards.
use anyhow::{Context, Result};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::{
    artifacts,
    board::{Board, BoardPatch, Edge, Group, Node},
    state::App,
};

pub const CREATE: &str = "board_create";
pub const UPDATE: &str = "board_update";
pub const READ: &str = "board_read";
pub const NAMES: [&str; 3] = [CREATE, UPDATE, READ];

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Create {
    pub title: String,
    pub nodes: Vec<Node>,
    pub edges: Vec<Edge>,
    #[serde(default)]
    pub groups: Vec<Group>,
}

impl Create {
    pub fn into_board(self) -> (String, Board) {
        (
            self.title,
            Board {
                nodes: self.nodes,
                edges: self.edges,
                groups: self.groups,
                positions: vec![],
                strokes: vec![],
            },
        )
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Update {
    pub id: String,
    pub patch: BoardPatch,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Read {
    pub id: String,
}

pub fn writes_board(tool: &str) -> bool {
    matches!(tool, CREATE | UPDATE)
}

pub fn thread_label(tool: &str, args: &Value) -> Option<(String, String)> {
    let count = |key: &str| args["patch"][key].as_array().map_or(0, Vec::len);
    let quantity = |n: usize, noun: &str| {
        format!("{n} {noun}{}", if n == 1 { "" } else { "s" })
    };
    Some(match tool {
        CREATE => {
            let title = args["title"].as_str().unwrap_or("").split_whitespace().collect::<Vec<_>>().join(" ");
            let title = if title.is_empty() { "a board" } else { &title };
            let count = args["nodes"].as_array().map_or(0, Vec::len);
            ("Drew".into(), format!("{title} · {}", quantity(count, "node")))
        }
        UPDATE => {
            let detail = [
                (count("nodes"), "node edit"),
                (count("edges"), "edge edit"),
                (count("groups"), "group edit"),
                (count("removeNodes"), "node removal"),
                (count("removeEdges"), "edge removal"),
                (count("removeGroups"), "group removal"),
            ]
            .into_iter()
            .filter(|(n, _)| *n > 0)
            .map(|(n, noun)| quantity(n, noun))
            .collect::<Vec<_>>()
            .join(", ");
            ("Updated the board".into(), detail)
        }
        READ => (label(READ)?.into(), String::new()),
        _ => return None,
    })
}

pub fn label(tool: &str) -> Option<&'static str> {
    Some(match tool {
        CREATE => "Created architecture board",
        UPDATE => "Updated architecture board",
        READ => "Read architecture board",
        _ => return None,
    })
}

fn object(properties: Value, required: &[&str]) -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "properties": properties,
        "required": required,
    })
}

fn array(items: Value) -> Value {
    json!({ "type": "array", "items": items })
}

pub fn definitions() -> [Value; 3] {
    let string = json!({ "type": "string" });
    let id = json!({
        "type": "string", "minLength": 1, "maxLength": 80,
        "pattern": "^[A-Za-z0-9_.-]+$"
    });
    let nodes = array(object(
        json!({
            "id": id, "label": string,
            "kind": { "enum": ["service", "store", "client", "queue", "external", "note"] },
            "group": id, "note": string,
        }),
        &["id", "label"],
    ));
    let edges = array(object(
        json!({
            "id": id, "from": id, "to": id, "label": string,
            "style": { "enum": ["solid", "dashed"] },
            "direction": { "enum": ["forward", "both"] },
            "relation": {
                "enum": ["flow", "resource"],
                "description": "Use resource for a store or supporting process alongside the main flow."
            },
        }),
        &["id", "from", "to"],
    ));
    let groups = array(object(
        json!({ "id": id, "label": string }),
        &["id", "label"],
    ));
    let removals = array(id);
    [
        json!({
            "name": CREATE,
            "description": "Draw an architecture board in this session. Describe the graph with short human-readable labels, stable ids and directed edges. Crew arranges it automatically. Group related nodes using their group id. Keep the returned board id for later updates.",
            "inputSchema": object(json!({ "title": string, "nodes": nodes, "edges": edges, "groups": groups }), &["title", "nodes", "edges"]),
            "annotations": { "title": label(CREATE), "readOnlyHint": false, "destructiveHint": false, "openWorldHint": false },
        }),
        json!({
            "name": UPDATE,
            "description": "Update a board in this session. Supply complete records for the ids you want to add or replace. Pass ids to remove in removeNodes, removeEdges or removeGroups. Removing a node removes its edges; removing a group keeps its member nodes. All changes are applied together after validation.",
            "inputSchema": object(json!({
                "id": string,
                "patch": object(json!({
                    "nodes": nodes, "edges": edges, "groups": groups,
                    "removeNodes": removals, "removeEdges": removals, "removeGroups": removals,
                }), &[]),
            }), &["id", "patch"]),
            "annotations": { "title": label(UPDATE), "readOnlyHint": false, "destructiveHint": true, "idempotentHint": true, "openWorldHint": false },
        }),
        json!({
            "name": READ,
            "description": "Read the latest semantic graph of a board in this session before answering a question about it or updating it.",
            "inputSchema": object(json!({ "id": string }), &["id"]),
            "annotations": { "title": label(READ), "readOnlyHint": true, "openWorldHint": false },
        }),
    ]
}

pub fn call(app: &App, sid: &str, tool: &str, args: &Value) -> Result<Value> {
    match tool {
        CREATE => {
            let create: Create =
                serde_json::from_value(args.clone()).context("invalid board_create arguments")?;
            let (title, board) = create.into_board();
            let id = format!("board-{}", crate::agent_tools::random_key());
            artifacts::publish(
                app,
                sid,
                json!({
                    "id": id, "kind": "board", "title": title, "data": board,
                }),
            )?;
            Ok(json!({ "id": id, "title": title }))
        }
        UPDATE => {
            let Update { id, patch } =
                serde_json::from_value(args.clone()).context("invalid board_update arguments")?;
            artifacts::update_board(app, sid, &id, patch)?;
            Ok(json!({ "id": id }))
        }
        READ => {
            let Read { id } =
                serde_json::from_value(args.clone()).context("invalid board_read arguments")?;
            artifacts::read_board(app, sid, &id)
        }
        _ => anyhow::bail!("unknown board tool"),
    }
}
