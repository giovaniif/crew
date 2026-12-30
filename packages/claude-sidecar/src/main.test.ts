import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("the sidecar's entry point bundles", async () => {
  const result = await Bun.build({ entrypoints: [`${import.meta.dir}/main.ts`], target: "bun", throw: false });
  expect(result.logs.filter((l) => l.level === "error").map(String)).toEqual([]);
  expect(result.success).toBe(true);
});

test("the bridge reports every stretch of Claude's work as one turn", async () => {
  const bin = mkdtempSync(join(tmpdir(), "yard-claude-turns-"));
  symlinkSync(`${import.meta.dir}/fake-claude.fixture.ts`, join(bin, "claude"));
  const bridge = Bun.spawn([process.execPath, `${import.meta.dir}/main.ts`], {
    cwd: bin,
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, HOME: bin },
    stdin: "pipe",
    stdout: "pipe",
  });
  bridge.stdin.write(`${JSON.stringify({ type: "start", cwd: bin, model: "TEST-model" })}\n${JSON.stringify({ type: "user", text: "TEST-go" })}\n`);
  bridge.stdin.flush();
  const seen: string[] = [];
  let rest = "";
  for await (const chunk of bridge.stdout.pipeThrough(new TextDecoderStream())) {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop() ?? "";
    for (const line of lines) {
      const { event } = JSON.parse(line);
      if (event) seen.push(event.text ?? event.type);
    }
    if (seen.at(-1) === "turn_completed" && seen.includes("TEST-the background command finished")) break;
  }
  bridge.kill();
  rmSync(bin, { recursive: true });
  expect(seen).toEqual(["TEST-answer", "turn_completed", "turn_started", "TEST-the background command finished", "turn_completed"]);
}, 20_000);
