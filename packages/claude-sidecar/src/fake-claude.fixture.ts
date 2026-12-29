#!/usr/bin/env bun
import { createInterface } from "node:readline";

const write = (message: Record<string, unknown>) =>
  process.stdout.write(`${JSON.stringify({ session_id: "TEST-claude", uuid: crypto.randomUUID(), ...message })}\n`);
const say = (text: string) => write({ type: "assistant", parent_tool_use_id: null, message: { role: "assistant", content: [{ type: "text", text }] } });
const end = (origin: string) => write({ type: "result", subtype: "success", is_error: false, result: "", origin: { kind: origin } });

createInterface({ input: process.stdin }).on("line", (line) => {
  const message = JSON.parse(line);
  if (message.type === "control_request") {
    write({ type: "control_response", response: { subtype: "success", request_id: message.request_id, response: { commands: [], models: [], account: {} } } });
  }
  if (message.type === "user") {
    end("task-notification");
    say("TEST-answer");
    end("human");
    say("TEST-the background command finished");
    end("task-notification");
  }
});
