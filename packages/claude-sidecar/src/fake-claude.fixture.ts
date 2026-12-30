#!/usr/bin/env bun
import { createInterface } from "node:readline";

const write = (message: Record<string, unknown>) =>
  process.stdout.write(`${JSON.stringify({ session_id: "TEST-claude", uuid: crypto.randomUUID(), ...message })}\n`);
const say = (text: string) => write({ type: "assistant", parent_tool_use_id: null, message: { role: "assistant", content: [{ type: "text", text }] } });
const end = (origin: string) => write({ type: "result", subtype: "success", is_error: false, result: "", origin: { kind: origin } });

const use = (id: string) =>
  write({
    type: "assistant",
    parent_tool_use_id: null,
    message: { role: "assistant", content: [{ type: "tool_use", id, name: "Bash", input: { command: "sleep 600" } }] },
  });
const used = (id: string) =>
  write({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "TEST-moved" }] } });

createInterface({ input: process.stdin }).on("line", (line) => {
  const message = JSON.parse(line);
  if (message.type === "control_request") {
    write({
      type: "control_response",
      response: { subtype: "success", request_id: message.request_id, response: { commands: [], models: [], account: {}, backgrounded: true } },
    });
  }
  if (message.type === "control_request" && message.request.subtype === "background_tasks") {
    used(message.request.tool_use_id);
    say("TEST-here is your answer");
    end("human");
    write({
      type: "system",
      subtype: "task_notification",
      task_id: "t1",
      tool_use_id: message.request.tool_use_id,
      status: "completed",
      summary: "",
      output_file: "",
    });
    say("TEST-the long command finished");
    end("task-notification");
    return;
  }
  if (message.type === "user" && JSON.stringify(message.message).includes("TEST-long")) return use("toolu_long");
  if (message.type === "user") {
    end("task-notification");
    say("TEST-answer");
    end("human");
    say("TEST-the background command finished");
    end("task-notification");
  }
});
