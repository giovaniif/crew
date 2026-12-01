import { beforeEach, describe, expect, test } from "bun:test";
import { BUG_REPORTER_MARGIN, BUG_REPORTER_SIZE, clampReporter, fixerAgent, loadBugReporter, reportMessage, saveBugReporter } from "./bugReporter";
import type { Agent } from "./protocol";

class Memory {
  map = new Map<string, string>();
  events: string[] = [];
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.map.set(key, value);
  }
}

const memory = new Memory();
(globalThis as any).window = {
  localStorage: memory,
  innerWidth: 1200,
  innerHeight: 800,
  dispatchEvent(event: { type: string }) {
    memory.events.push(event.type);
    return true;
  },
};

beforeEach(() => {
  memory.map.clear();
  memory.events.length = 0;
});

const agent = (patch: Partial<Agent>): Agent =>
  ({ id: "g1", name: "Fixer", handle: "Fixer", host: "local", ...patch }) as Agent;

describe("the bug reporter's place", () => {
  test("starts on, in the corner, and survives junk", () => {
    expect(loadBugReporter()).toEqual({ on: true, x: null, y: null });
    memory.map.set("yard.bugReporter", "{not json");
    expect(loadBugReporter()).toEqual({ on: true, x: null, y: null });
    memory.map.set("yard.bugReporter", JSON.stringify({ on: false, x: "left", y: 12 }));
    expect(loadBugReporter()).toEqual({ on: false, x: null, y: 12 });
  });

  test("saves what the button and Settings share", () => {
    saveBugReporter({ on: false, x: 40, y: 50 });
    expect(JSON.parse(memory.map.get("yard.bugReporter")!)).toEqual({ on: false, x: 40, y: 50 });
    expect(memory.events).toEqual(["switchyard:bug-reporter"]);
  });

  test("keeping it on screen", () => {
    expect(clampReporter(-100, -100, 1200, 800)).toEqual({ x: BUG_REPORTER_MARGIN, y: BUG_REPORTER_MARGIN });
    expect(clampReporter(5000, 5000, 1200, 800)).toEqual({
      x: 1200 - BUG_REPORTER_SIZE - BUG_REPORTER_MARGIN,
      y: 800 - BUG_REPORTER_SIZE - BUG_REPORTER_MARGIN,
    });
    expect(clampReporter(40.4, 50.6, 1200, 800)).toEqual({ x: 40, y: 51 });
  });
});

describe("who gets the report", () => {
  test("finds the Fixer here rather than on a host", () => {
    const host = agent({ id: "h1", host: "host-a" });
    const local = agent({ id: "l1" });
    expect(fixerAgent([host, local])?.id).toBe("l1");
    expect(fixerAgent([host])?.id).toBe("h1");
  });

  test("matches the handle or the name, ignoring case", () => {
    expect(fixerAgent([agent({ name: "Someone", handle: "FIXER" })])?.id).toBe("g1");
    expect(fixerAgent([agent({ name: "fixer", handle: undefined })])?.id).toBe("g1");
    expect(fixerAgent([agent({ name: "Firefighter", handle: "Firefighter" })])).toBeUndefined();
  });

  test("finds it under another name by what it is for", () => {
    const renamed = agent({
      id: "r1",
      name: "Switchyard - Engineer",
      handle: "Switchyard-Engineer",
      instructions: "You are Fixer, Switchyard's bug-fix agent. Each message here is a bug report from the Switchyard app's floating reporter.",
    });
    expect(fixerAgent([renamed])?.id).toBe("r1");
    expect(fixerAgent([agent({ name: "Engineer", handle: "Engineer", about: "Ships features", instructions: "Work on features." })])).toBeUndefined();
  });
});

describe("the report", () => {
  test("carries the words and where they were", () => {
    const text = reportMessage("  the button is cut off  ", "#/agents/g1", new Date("2026-12-01T18:00:00Z"));
    expect(text).toBe("Bug report from the Switchyard app.\n\nthe button is cut off\n\nPage: #/agents/g1\nSent: 2026-12-01T18:00:00.000Z");
  });

  test("an image-only report still says where", () => {
    const text = reportMessage("   ", "", new Date("2026-12-01T18:00:00Z"));
    expect(text).toBe("Bug report from the Switchyard app.\n\nPage: #/\nSent: 2026-12-01T18:00:00.000Z");
  });
});
