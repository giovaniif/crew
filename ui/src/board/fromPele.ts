import type { Board, BoardEdge, BoardGroup, BoardNode } from "./model";

// The fields used from pele@1.13.0's parse() output. The Mermaid view owns
// the parser dependency. The board accepts its resulting graph.
type FlowModel = {
  nodes: ReadonlyMap<string, { text?: string; type?: string }>;
  subgraphs: readonly { id: string; title: string; nodes: readonly string[] }[];
  edges: readonly { start: string; end: string; text: string; type?: string; stroke?: string }[];
};

type StateModel = {
  graph: {
    nodes: readonly {
      id: string; label?: string; description: readonly string[];
      isGroup: boolean; parentId?: string; shape?: string; noteFor?: string;
    }[];
    edges: readonly { start: string; end: string; label: string; pattern?: string }[];
  };
};

type SourceEdge = Omit<BoardEdge, "id">;
type SourceGraph = { nodes: BoardNode[]; groups: BoardGroup[]; edges: SourceEdge[] };

function limit(text: string, max: number) {
  return Array.from(text.trim()).slice(0, max).join("");
}

function label(text: string | undefined, fallback: string) {
  return limit(text ?? "", 160) || limit(fallback, 160) || "Unnamed";
}

function flowGraph(model: FlowModel): SourceGraph {
  const groups = model.subgraphs.map(group => ({ id: group.id, label: label(group.title, group.id) }));
  const groupIds = new Set(groups.map(group => group.id));
  const membership = new Map<string, string>();
  for (const group of model.subgraphs) {
    for (const node of group.nodes) membership.set(node, group.id);
  }
  const nodes = [...model.nodes].filter(([id]) => !groupIds.has(id)).map(([id, node]): BoardNode => ({
    id, label: label(node.text, id), group: membership.get(id),
    kind: ["cylinder", "cyl", "database", "datastore", "db"].includes(node.type ?? "") ? "store" : undefined,
  }));
  const edges = model.edges.filter(edge => edge.stroke !== "invisible").map((edge): SourceEdge => ({
    from: edge.start, to: edge.end, label: limit(edge.text, 160) || undefined,
    style: edge.stroke === "dotted" ? "dashed" : undefined,
    direction: edge.type?.startsWith("double_") ? "both" : edge.type === "arrow_open" ? "none" : undefined,
  }));
  return { nodes, groups, edges };
}

function stateGraph(model: StateModel): SourceGraph {
  if (!model.graph) throw new Error("Pele did not return a state graph.");
  const { nodes, edges } = model.graph;
  const parents = new Map(nodes.map(node => [node.id, node.parentId]));
  return {
    groups: nodes.filter(node => node.isGroup && node.shape !== "noteGroup").map(node => ({
      id: node.id, label: label(node.label, node.shape === "divider" ? "Region" : node.id),
    })),
    nodes: nodes.filter(node => !node.isGroup).map(node => ({
      id: node.id,
      label: node.shape === "stateStart" ? "Start" : node.shape === "stateEnd" ? "End" : label(node.label, node.id),
      group: node.noteFor ? parents.get(node.noteFor) : node.parentId,
      note: limit(node.description.join("\n"), 2000) || undefined,
      kind: node.shape === "note" ? "note" : undefined,
    })),
    edges: edges.map(edge => ({
      from: edge.start, to: edge.end, label: limit(edge.label, 160) || undefined,
      style: edge.pattern === "dashed" ? "dashed" : undefined,
    })),
  };
}

function validIds(ids: Iterable<string>) {
  const result = new Map<string, string>();
  const used = new Set<string>();
  for (const source of [...new Set(ids)].sort()) {
    const stem = source.replace(/[^a-zA-Z0-9_.-]/g, "-").slice(0, 72) || "item";
    let id = stem;
    for (let duplicate = 2; used.has(id); duplicate++) id = `${stem}-${duplicate}`;
    used.add(id);
    result.set(source, id);
  }
  return result;
}

/** Convert a parsed flowchart or state diagram into an editable semantic board. */
export function boardFromPele(model: { type: string }): Board {
  const graph = model.type === "flowchart" ? flowGraph(model as { type: string } & FlowModel)
    : model.type === "state" ? stateGraph(model as { type: string } & StateModel) : undefined;
  if (!graph) throw new Error("Open as board supports flowcharts and state diagrams.");

  const groups = new Map(graph.groups.map(group => [group.id, group.label]));
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  // A board edge connects nodes. Give direct links to a subgraph an endpoint
  // inside that group so the relationship and all its members stay editable.
  for (const edge of graph.edges) {
    for (const id of [edge.from, edge.to]) {
      if (!nodes.has(id)) nodes.set(id, { id, label: groups.get(id) ?? label(id, id), group: groups.has(id) ? id : undefined });
    }
  }

  if (!nodes.size) throw new Error("This diagram has no board nodes.");
  if (nodes.size > 200 || graph.edges.length > 400 || groups.size > 50) {
    throw new Error("A board supports up to 200 nodes, 400 edges and 50 groups.");
  }

  const nodeIds = validIds(nodes.keys());
  const groupIds = validIds(groups.keys());
  return {
    nodes: [...nodes.values()].map(({ id, group, ...node }) => ({
      ...node, id: nodeIds.get(id)!, group: group === undefined ? undefined : groupIds.get(group),
    })),
    groups: [...groups].map(([id, label]) => ({ id: groupIds.get(id)!, label })),
    edges: graph.edges.map((edge, index) => ({ ...edge,
      id: `edge-${index + 1}`, from: nodeIds.get(edge.from)!, to: nodeIds.get(edge.to)!,
    })),
  };
}
