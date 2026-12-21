import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { Agent, ToolItem } from "../protocol";
import type { Row } from "../thread";
import { buildChatUIHost, entriesToUIMessage, toToolCallState } from "./adapter";
import { TanStackLiveActivity, TanStackMateActivity, TanStackPartsDeck, TanStackTurnFold } from "./TanStackToolActivity";

const sampleAgent: Agent = {
  id: "a1",
  name: "Reviewer",
  handle: "Reviewer",
  about: "Reviews PRs",
  instructions: "",
  memory: "",
  color: "violet",
  face: "happy",
  engine: "claude",
  model: "claude-haiku-5-5",
  effort: "medium",
  permission: "ask",
  cwd: "",
  host: "local",
  setup: false,
  createdAt: 0,
  updatedAt: 0,
};

const mkTool = (over: Partial<ToolItem> = {}): ToolItem => ({
  kind: "tool",
  key: "e1",
  itemId: "t1",
  toolKind: "command",
  title: "Ran",
  detail: "cargo test",
  state: "running",
  ...over,
});

describe("TanStack AI adapter", () => {
  test("maps tool lifecycle states to TanStack AI ToolCallState", () => {
    expect(toToolCallState(mkTool({ state: "running" }))).toBe("input-streaming");
    expect(toToolCallState(mkTool({ state: "running", asked: "waiting" }))).toBe("approval-requested");
    expect(toToolCallState(mkTool({ state: "ok" }))).toBe("complete");
    expect(toToolCallState(mkTool({ state: "failed" }))).toBe("error");
    expect(toToolCallState(mkTool({ state: "failed", asked: "denied" }))).toBe("error");
  });

  test("pairs completed tools with ToolResultPart and converts subagents into SubagentHandle", () => {
    const sub = mkTool({
      key: "a1",
      itemId: "agent-1",
      toolKind: "other",
      title: "Agent",
      detail: "Survey the repo",
      agent: "general-purpose",
      state: "ok",
      ms: 2_000,
      output: "All good",
      steps: [mkTool({ key: "c1", itemId: "child-1", toolKind: "read", title: "Read", detail: "README.md", state: "ok" })],
    });
    const msg = entriesToUIMessage("m1", [
      { kind: "reasoning", key: "r1", itemId: "r1", text: "**Plan**\nCheck files", streaming: false },
      mkTool({ key: "e1", itemId: "t1", state: "ok", output: "ok" }),
      sub,
    ]);
    expect(msg.parts.map((p) => p.type)).toEqual(["activity", "tool-call", "tool-result", "subagent"]);

    const host = buildChatUIHost("m1", [sub], false);
    expect(host.subagents).toHaveLength(1);
    expect(host.subagents[0]?.name).toBe("subagent");
    expect(host.subagents[0]?.messages).toHaveLength(1);
  });
});

describe("TanStack AI createChatUI components", () => {
  test("TanStackPartsDeck renders typed command, read, reasoning, and subagent cards through createChatUI", () => {
    const html = renderToStaticMarkup(
      <TanStackPartsDeck
        id="deck-1"
        entries={[
          { kind: "reasoning", key: "r1", itemId: "r1", text: "**Checking tests**\nLooking closely", streaming: true },
          mkTool({ key: "e1", itemId: "t1", toolKind: "command", detail: "bun test", state: "ok", output: "679 pass" }),
          mkTool({ key: "e2", itemId: "t2", toolKind: "read", title: "Read", detail: "src/app.tsx", state: "running" }),
          mkTool({
            key: "a1",
            itemId: "a1",
            toolKind: "other",
            title: "Agent",
            detail: "Survey repo",
            agent: "general-purpose",
            state: "ok",
            ms: 2_000,
            steps: [mkTool({ key: "c1", itemId: "c1", toolKind: "read", title: "Read", detail: "README.md", state: "ok" })],
          }),
        ]}
        running
      />,
    );
    expect(html).toContain("tsai-deck");
    expect(html).toContain("Thinking");
    expect(html).toContain("Checking tests");
    expect(html).toContain("$ bun test");
    expect(html).toContain("Done");
    expect(html).toContain("src/app.tsx");
    expect(html).toContain("Running");
    expect(html).toContain("Survey repo");
    expect(html).toContain("general-purpose");
    expect(html).toContain("1 step");
  });

  test("TanStackLiveActivity renders live streaming cards for both coding sessions and mates", () => {
    const sessionHtml = renderToStaticMarkup(
      <TanStackLiveActivity entries={[mkTool({ state: "running" })]} since={null} actor={{ kind: "engine", engine: "claude" }} />,
    );
    expect(sessionHtml).toContain("tsai-live");
    expect(sessionHtml).toContain("Working");
    expect(sessionHtml).toContain("1 step");
    expect(sessionHtml).toContain("$ cargo test");

    const mateHtml = renderToStaticMarkup(
      <TanStackLiveActivity entries={[mkTool({ state: "running" })]} since={null} actor={{ kind: "agent", agent: sampleAgent }} />,
    );
    expect(mateHtml).toContain("agent-avatar");
    expect(mateHtml).toContain("--activity-accent:var(--mate-bubble-fill, var(--ink))");
  });

  test("TanStackTurnFold and TanStackMateActivity collapse cleanly when settled", () => {
    const foldRow: Extract<Row, { type: "fold" }> = {
      type: "fold",
      key: "f1",
      rows: [{ type: "work", key: "w1", entries: [mkTool({ state: "ok" })], live: false }],
      ms: 4_000,
      status: "completed",
      summary: "Ran 1 command",
      steps: 1,
    };
    const foldHtml = renderToStaticMarkup(<TanStackTurnFold row={foldRow} render={() => null} actor={{ kind: "engine", engine: "claude" }} />);
    expect(foldHtml).toContain("Worked for 4s");
    expect(foldHtml).toContain("1 step");
    expect(foldHtml).toContain("Ran 1 command");
    expect(foldHtml).not.toContain("tsai-card");

    const mateRow: Extract<Row, { type: "activity" }> = {
      type: "activity",
      key: "act-1",
      entries: [mkTool({ state: "failed" })],
      failed: true,
      live: false,
      ms: 3_000,
    };
    const mateHtml = renderToStaticMarkup(<TanStackMateActivity row={mateRow} render={() => null} actor={{ kind: "agent", agent: sampleAgent }} />);
    expect(mateHtml).toContain("Activity");
    expect(mateHtml).toContain("1 step");
    expect(mateHtml).toContain("3s");
    expect(mateHtml).toContain("Failed step");
    expect(mateHtml).not.toContain("tsai-card");
  });
});
