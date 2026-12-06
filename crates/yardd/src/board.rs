//! The semantic board payload. Geometry is derived by the web renderer.
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Board {
    pub nodes: Vec<Node>,
    pub edges: Vec<Edge>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub groups: Vec<Group>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub positions: Vec<Position>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Node {
    pub id: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<NodeKind>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum NodeKind {
    Service,
    Store,
    Client,
    Queue,
    External,
    Note,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Edge {
    pub id: String,
    pub from: String,
    pub to: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub style: Option<EdgeStyle>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub direction: Option<EdgeDirection>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub relation: Option<EdgeRelation>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum EdgeStyle {
    Solid,
    Dashed,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum EdgeDirection {
    Forward,
    Both,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum EdgeRelation {
    Flow,
    Resource,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Group {
    pub id: String,
    pub label: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Position {
    pub id: String,
    pub x: f64,
    pub y: f64,
}

fn ids<'a>(
    kind: &str,
    values: impl Iterator<Item = &'a String>,
) -> Result<HashSet<&'a str>, String> {
    let mut ids = HashSet::new();
    for id in values {
        if id.is_empty()
            || id.len() > 80
            || !id
                .bytes()
                .all(|ch| ch.is_ascii_alphanumeric() || b"_.-".contains(&ch))
        {
            return Err(format!(
                "Invalid {kind} id: use 1–80 letters, digits, dots, underscores or hyphens."
            ));
        }
        if !ids.insert(id.as_str()) {
            return Err(format!("Duplicate {kind} id: {id}."));
        }
    }
    Ok(ids)
}

fn validate_label(label: &str) -> Result<(), String> {
    if label.trim().is_empty() || label.chars().count() > 160 {
        return Err("Board labels must contain 1–160 characters.".into());
    }
    Ok(())
}

impl Board {
    pub fn validate(&self) -> Result<(), String> {
        if self.nodes.len() > 200 || self.edges.len() > 400 || self.groups.len() > 50 {
            return Err("A board supports up to 200 nodes, 400 edges and 50 groups.".into());
        }
        let nodes = ids("node", self.nodes.iter().map(|node| &node.id))?;
        let groups = ids("group", self.groups.iter().map(|group| &group.id))?;
        ids("edge", self.edges.iter().map(|edge| &edge.id))?;
        ids(
            "position",
            self.positions.iter().map(|position| &position.id),
        )?;
        for group in &self.groups {
            validate_label(&group.label)?;
        }
        for node in &self.nodes {
            validate_label(&node.label)?;
            if let Some(group) = &node.group {
                if !groups.contains(group.as_str()) {
                    return Err(format!("Node {} refers to missing group {group}.", node.id));
                }
            }
            if node
                .note
                .as_ref()
                .is_some_and(|note| note.chars().count() > 2000)
            {
                return Err("Board notes support up to 2,000 characters.".into());
            }
        }
        for edge in &self.edges {
            for node in [&edge.from, &edge.to] {
                if !nodes.contains(node.as_str()) {
                    return Err(format!("Edge {} refers to missing node {node}.", edge.id));
                }
            }
            if let Some(label) = &edge.label {
                validate_label(label)?;
            }
        }
        for position in &self.positions {
            if !nodes.contains(position.id.as_str()) {
                return Err(format!("Position refers to missing node {}.", position.id));
            }
            if ![position.x, position.y]
                .iter()
                .all(|value| value.abs() <= 1_000_000.)
            {
                return Err("Board positions must be finite and within ±1,000,000.".into());
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn crew() -> Board {
        serde_json::from_str(include_str!("../../../verify/fixtures/crew-board.json")).unwrap()
    }

    #[test]
    fn c1_graph_round_trips_without_manual_positions() {
        let board = crew();
        assert_eq!(board.nodes.len(), 16);
        assert!(board.positions.is_empty());
        assert_eq!(board.validate(), Ok(()));
        assert_eq!(
            serde_json::from_value::<Board>(serde_json::to_value(&board).unwrap()).unwrap(),
            board
        );
    }

    #[test]
    fn refuses_duplicate_ids_dangling_references_and_invalid_pins() {
        let mut board = crew();
        board.nodes.push(board.nodes[0].clone());
        assert!(board.validate().unwrap_err().contains("Duplicate node"));
        board.nodes.pop();
        board.nodes[0].group = Some("absent".into());
        assert!(board.validate().unwrap_err().contains("missing group"));
        board.nodes[0].group = None;
        board.edges[0].to = "absent".into();
        assert!(board.validate().unwrap_err().contains("missing node"));
        board.edges.remove(0);
        board.positions.push(Position {
            id: board.nodes[0].id.clone(),
            x: f64::INFINITY,
            y: 0.,
        });
        assert!(board.validate().unwrap_err().contains("finite"));
    }
}
