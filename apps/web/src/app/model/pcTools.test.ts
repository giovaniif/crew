import { expect, test } from "bun:test";
import { pcBridge } from "./pcTools";

function page(inApp: boolean) {
  const emitted: unknown[][] = [];
  const w: any = new EventTarget();
  if (inApp) w.__TAURI__ = { event: { emit: async (...args: unknown[]) => void emitted.push(args) } };
  return { w, emitted };
}

test("the app's tools are offered, called and answered through the page", () => {
  const { w, emitted } = page(true);
  const sent: object[] = [];
  const bridge = pcBridge((msg) => sent.push(msg), w);
  expect(emitted).toEqual([["crew:pc-ready", null]]);
  w.__CREW_PC_TOOLS__ = ["figma"];
  w.dispatchEvent(new Event("crew:pc-tools"));
  const call = { op: "pc.call", id: 1, tool: "figma" };
  expect(bridge.hear(call)).toBe(true);
  expect(emitted[1]).toEqual(["crew:pc-call", call]);
  w.dispatchEvent(new CustomEvent("crew:pc-reply", { detail: { id: 1, status: 200, op: "session.create" } }));
  expect(sent).toEqual([
    { op: "pc.offer", tools: ["figma"] },
    { op: "pc.reply", id: 1, status: 200 },
  ]);
  bridge.close();
  w.dispatchEvent(new Event("crew:pc-tools"));
  expect(sent).toHaveLength(2);
});

test("a browser offers nothing", () => {
  const sent: object[] = [];
  const bridge = pcBridge((msg) => sent.push(msg), page(false).w);
  expect(bridge.hear({ op: "sessions" })).toBe(false);
  expect(sent).toEqual([]);
});
