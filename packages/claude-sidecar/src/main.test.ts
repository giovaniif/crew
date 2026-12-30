import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("the sidecar's entry point bundles", async () => {
  const result = await Bun.build({ entrypoints: [`${import.meta.dir}/main.ts`], target: "bun", throw: false });
  expect(result.logs.filter((l) => l.level === "error").map(String)).toEqual([]);
  expect(result.success).toBe(true);
});

async function drive(text: string, last: string, onEvent?: (event: any, send: (message: object) => void) => void) {
  const bin = mkdtempSync(join(tmpdir(), "yard-claude-turns-"));
  symlinkSync(`${import.meta.dir}/fake-claude.fixture.ts`, join(bin, "claude"));
  const bridge = Bun.spawn([process.execPath, `${import.meta.dir}/main.ts`], {
    cwd: bin,
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, HOME: bin },
    stdin: "pipe",
    stdout: "pipe",
  });
  const send = (message: object) => {
    bridge.stdin.write(`${JSON.stringify(message)}\n`);
    bridge.stdin.flush();
  };
  send({ type: "start", cwd: bin, model: "TEST-model" });
  send({ type: "user", text });
  const seen: string[] = [];
  let rest = "";
  for await (const chunk of bridge.stdout.pipeThrough(new TextDecoderStream())) {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop() ?? "";
    for (const line of lines) {
      const { event } = JSON.parse(line);
      if (!event) continue;
      seen.push(`${event.text ?? event.type}${event.later ? " later" : ""}`);
      onEvent?.(event, send);
    }
    if (seen.at(-1) === "turn_completed" && seen.includes(last)) break;
  }
  bridge.kill();
  rmSync(bin, { recursive: true });
  return seen;
}

test("the bridge reports every stretch of Claude's work as one turn", async () => {
  const seen = await drive("TEST-go", "TEST-the background command finished");
  expect(seen).toEqual(["TEST-answer", "turn_completed", "turn_started", "TEST-the background command finished", "turn_completed"]);
}, 20_000);

test("a long command moves aside so Claude can answer, and the turn says more is coming", async () => {
  const seen = await drive("TEST-long", "TEST-the long command finished", (event, send) => {
    if (event.type === "tool_started") send({ type: "background" });
  });
  expect(seen).toEqual([
    "tool_started",
    "tool_completed",
    "TEST-here is your answer",
    "turn_completed later",
    "turn_started",
    "TEST-the long command finished",
    "turn_completed",
  ]);
}, 20_000);
