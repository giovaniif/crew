import { expect, test } from "bun:test";
import { createReadOnlyTools, readOnlyToolNames } from "./readOnlyTools";

const datadog = (tools: unknown[]) => [{ name: "claude.ai Datadog", status: "connected", tools }];

const statuses = [
  ...datadog([
    { name: "get_datadog_trace", annotations: { readOnly: true, openWorld: true } },
    { name: "hinted", annotations: { readOnlyHint: true } },
    { name: "execute_code_write", annotations: { destructive: true } },
    { name: "odd", annotations: { readOnly: true, destructive: true } },
    { name: "odd_hint", annotations: { readOnlyHint: true, destructiveHint: true } },
    { name: "plain" },
  ]),
  { name: "linear", status: "needs-auth", tools: [{ name: "ListIssues", annotations: { readOnly: true } }] },
];

test("only tools a connected server marks read-only and not destructive count", () => {
  expect([...readOnlyToolNames(statuses)].sort()).toEqual(["mcp__claude_ai_Datadog__get_datadog_trace", "mcp__claude_ai_Datadog__hinted"]);
  expect(readOnlyToolNames(null).size).toBe(0);
});

test("lookups reuse the list for 30 seconds, then read it again", async () => {
  let clock = 0;
  let calls = 0;
  let current: unknown = statuses;
  const isReadOnly = createReadOnlyTools(
    async () => {
      calls++;
      return current;
    },
    () => clock,
  );
  expect(await isReadOnly("Bash")).toBe(false);
  expect(calls).toBe(0);
  expect(await isReadOnly("mcp__claude_ai_Datadog__get_datadog_trace")).toBe(true);
  expect(await isReadOnly("mcp__claude_ai_Datadog__execute_code_write")).toBe(false);
  clock = 29_999;
  expect(await isReadOnly("mcp__claude_ai_Datadog__get_datadog_trace")).toBe(true);
  expect(calls).toBe(1);
  current = datadog([{ name: "get_datadog_trace", annotations: { destructive: true } }]);
  clock = 30_000;
  expect(await isReadOnly("mcp__claude_ai_Datadog__get_datadog_trace")).toBe(false);
  expect(calls).toBe(2);
});

test("checks that arrive together share one read", async () => {
  let calls = 0;
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => {
    release = r;
  });
  const isReadOnly = createReadOnlyTools(async () => {
    calls++;
    await gate;
    return statuses;
  });
  const first = isReadOnly("mcp__claude_ai_Datadog__get_datadog_trace");
  const second = isReadOnly("mcp__claude_ai_Datadog__hinted");
  release();
  expect(await Promise.all([first, second])).toEqual([true, true]);
  expect(calls).toBe(1);
});

test("a failed status read allows nothing", async () => {
  const isReadOnly = createReadOnlyTools(async () => {
    throw new Error("gone");
  });
  expect(await isReadOnly("mcp__claude_ai_Datadog__get_datadog_trace")).toBe(false);
});
