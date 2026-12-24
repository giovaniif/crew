import { expect, test } from "bun:test";
import { createReadOnlyTools, readOnlyToolNames } from "./readOnlyTools";

const statuses = [
  {
    name: "claude.ai Datadog",
    status: "connected",
    tools: [
      { name: "get_datadog_trace", annotations: { readOnly: true, openWorld: true } },
      { name: "execute_code_write", annotations: { destructive: true } },
      { name: "odd", annotations: { readOnly: true, destructive: true } },
      { name: "plain" },
    ],
  },
  { name: "linear", status: "needs-auth", tools: [{ name: "ListIssues", annotations: { readOnly: true } }] },
];

test("only tools a connected server marks read-only and not destructive count", () => {
  expect([...readOnlyToolNames(statuses)]).toEqual(["mcp__claude_ai_Datadog__get_datadog_trace"]);
  expect(readOnlyToolNames(null).size).toBe(0);
});

test("lookups refresh on a miss at most every 30 seconds and ignore other tools", async () => {
  let calls = 0;
  const isReadOnly = createReadOnlyTools(async () => {
    calls++;
    return statuses;
  });
  expect(await isReadOnly("Bash")).toBe(false);
  expect(calls).toBe(0);
  expect(await isReadOnly("mcp__claude_ai_Datadog__get_datadog_trace")).toBe(true);
  expect(await isReadOnly("mcp__claude_ai_Datadog__execute_code_write")).toBe(false);
  expect(await isReadOnly("mcp__claude_ai_Datadog__get_datadog_trace")).toBe(true);
  expect(calls).toBe(1);
});

test("a failed status read allows nothing", async () => {
  const isReadOnly = createReadOnlyTools(async () => {
    throw new Error("gone");
  });
  expect(await isReadOnly("mcp__claude_ai_Datadog__get_datadog_trace")).toBe(false);
});
