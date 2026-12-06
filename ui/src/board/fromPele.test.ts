import { expect, test } from "bun:test";
import { boardFromPele } from "./fromPele";

test("imports Pele flowchart labels, group membership and edge semantics", () => {
  const model = {
    type: "flowchart",
    nodes: new Map([
      ["web ui", { text: "Web UI" }],
      ["web-ui", { text: "Database", type: "cylinder" }],
    ]),
    subgraphs: [{ id: "platform", title: "Platform", nodes: ["web-ui"] }],
    edges: [
      { start: "web ui", end: "web-ui", text: "SQL", type: "double_arrow_point", stroke: "dotted" },
      { start: "platform", end: "web ui", text: "", type: "arrow_open" },
      { start: "web-ui", end: "web ui", text: "", stroke: "invisible" },
    ],
  };
  const board = boardFromPele(model);
  expect(board.groups).toEqual([{ id: "platform", label: "Platform" }]);
  expect(board.nodes).toHaveLength(3);
  expect(new Set(board.nodes.map(node => node.id)).size).toBe(3);
  expect(board.nodes.find(node => node.label === "Database")).toMatchObject({ group: "platform", kind: "store" });
  expect(board.edges).toHaveLength(2);
  expect(board.edges[0]).toMatchObject({ label: "SQL", direction: "both", style: "dashed" });
  expect(board.edges[1]).toMatchObject({ from: "platform", direction: "none" });
  expect(board.positions).toBeUndefined();
});

test("imports Pele composite states, pseudostates, notes and labeled transitions", () => {
  const model = {
    type: "state",
    graph: {
      nodes: [
        { id: "outer", label: "Running", description: [], isGroup: true },
        { id: "outer_start", description: [], shape: "stateStart", isGroup: false, parentId: "outer" },
        { id: "pending", label: "Pending", description: ["Waiting for a reply"], isGroup: false, parentId: "outer" },
        { id: "root_end", description: [], shape: "stateEnd", isGroup: false },
      ],
      edges: [
        { start: "outer_start", end: "pending", label: "" },
        { start: "pending", end: "root_end", label: "Done" },
      ],
    },
  };
  const board = boardFromPele(model);
  expect(board.groups).toEqual([{ id: "outer", label: "Running" }]);
  expect(board.nodes).toMatchObject([
    { id: "outer_start", label: "Start", group: "outer" },
    { id: "pending", label: "Pending", group: "outer", note: "Waiting for a reply" },
    { id: "root_end", label: "End" },
  ]);
  expect(board.edges[1]).toMatchObject({ from: "pending", to: "root_end", label: "Done" });
  expect(() => boardFromPele({ type: "sequence" })).toThrow("supports flowcharts and state diagrams");
});
