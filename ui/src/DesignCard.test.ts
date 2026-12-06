import { expect, test } from "bun:test";
import { briefSummary } from "./DesignCard";

test("the card sums the brief up in one line", () => {
  expect(briefSummary({ brief: "x", screens: ["Overview"], sizes: ["desktop", "iphone"], directions: 3, files: [] })).toBe("Overview · Desktop and iPhone · 3 directions");
  expect(briefSummary({ brief: "x", screens: ["a", "b"], sizes: ["iphone"], directions: 1, files: [] })).toBe("2 screens · iPhone · 1 direction");
});


import { designProgress, frameLabel } from "./DesignCard";
import type { DesignState } from "./protocol";

const brief = (over: Partial<DesignState>): DesignState => ({ rounds: [], directions: 2, sizes: ["desktop", "iphone"], expected: 4, ...over });
const round = (n: number, names: string[]) => ({ round: n, at: 0, frames: names.map((name) => ({ name, bytes: 10 })) });

test("a frame's name reads as its direction and device", () => {
  expect(frameLabel("A-desktop.html")).toBe("A · desktop");
  expect(frameLabel("C-iphone.html")).toBe("C · iPhone");
  expect(frameLabel("hero.html")).toBe("hero");
});

test("while it designs, the written frames are ready, the next one is drafting", () => {
  const p = designProgress(brief({ ready: ["A-desktop.html"] }), true);
  expect(p.slots.map((s) => [s.name, s.state, s.round])).toEqual([
    ["A-desktop.html", "ready", 0],
    ["A-iphone.html", "drafting", null],
    ["B-desktop.html", "waiting", null],
    ["B-iphone.html", "waiting", null],
  ]);
  expect([p.done, p.total, p.next]).toEqual([1, 4, "A · iPhone"]);
});

test("between turns, the last round is what shows", () => {
  const all = ["A-desktop.html", "A-iphone.html", "B-desktop.html", "B-iphone.html"];
  const p = designProgress(brief({ rounds: [round(1, all.slice(0, 3)), round(2, all)] }), false);
  expect(p.slots.every((s) => s.state === "ready" && s.round === 2)).toBe(true);
  expect([p.done, p.total, p.next, p.round]).toEqual([4, 4, null, 2]);
  // A frame the round lacks is missing, not drafting.
  const short = designProgress(brief({ rounds: [round(1, all.slice(0, 3))] }), false);
  expect(short.slots[3].state).toBe("missing");
  expect(short.done).toBe(3);
});

test("a second round's progress starts again; earlier frames show until redrawn", () => {
  const all = ["A-desktop.html", "A-iphone.html", "B-desktop.html", "B-iphone.html"];
  const p = designProgress(brief({ rounds: [round(1, all)], ready: ["A-desktop.html"] }), true);
  expect(p.slots.map((s) => [s.state, s.round])).toEqual([["ready", 0], ["drafting", 1], ["waiting", 1], ["waiting", 1]]);
  expect(p.done).toBe(1);
});

test("without a brief's shape, the frames it made are the slots", () => {
  const p = designProgress({ rounds: [round(1, ["hero.html", "A-desktop.html"])] }, false);
  expect(p.slots.map((s) => s.name)).toEqual(["hero.html", "A-desktop.html"]);
  expect(p.total).toBe(2);
  // Frames off the brief's grid still show, after it.
  const extra = designProgress(brief({ directions: 1, sizes: ["desktop"], ready: ["A-desktop.html", "extra.html"] }), true);
  expect(extra.slots.map((s) => s.name)).toEqual(["A-desktop.html", "extra.html"]);
  expect(extra.total).toBe(1);
});

import { accountFacts, planName } from "./DesignCard";

test("a plan reads as its name", () => {
  expect(planName("max")).toBe("Claude Max");
  expect(planName("team")).toBe("Claude Team");
  expect(planName("pro")).toBe("Claude Pro");
  expect(planName("enterprise")).toBe("Claude Enterprise");
  expect(planName(undefined)).toBeNull();
  expect(planName("")).toBeNull();
});

test("an account row has its plan, login, what is left of each window, and a warning when low", () => {
  const now = Date.UTC(2026, 11, 6, 12);
  const usage = {
    claude: { windows: { five_hour: { utilization: 0.06, resetsAt: now / 1000 + 3600 }, seven_day: { utilization: 0.3, resetsAt: now / 1000 + 86400 } } },
    accounts: { w: { windows: { five_hour: { utilization: 0.82, resetsAt: now / 1000 + 5400 }, seven_day: { utilization: 0.19, resetsAt: null } } } },
  };
  const engines = { claude: { installed: true, loggedIn: true, account: "me@example.com", plan: "max" }, accounts: { w: { installed: true, loggedIn: true, account: "work@example.com", plan: "team" } } };
  const d = accountFacts("default", engines, usage, now);
  expect(d).toMatchObject({ plan: "Claude Max", login: "me@example.com", loggedOut: false, low: null });
  expect(d.meters.map((m) => [m.label, m.left])).toEqual([["5h", 94], ["Week", 70]]);
  const w = accountFacts("w", engines, usage, now);
  expect(w.plan).toBe("Claude Team");
  expect(w.meters.map((m) => [m.label, m.left, m.level])).toEqual([["5h", 18], ["Week", 81]].map(([l, n]) => [l, n, l === "5h" ? "warn" : "ok"]));
  expect(w.low).toMatch(/^Low on 5-hour usage, resets /);
});

test("a logged-out account says so; one never read says nothing", () => {
  const out = accountFacts("o", { accounts: { o: { installed: true, loggedIn: false } } }, {}, 0);
  expect(out).toMatchObject({ loggedOut: true, plan: null, login: null, meters: [] });
  expect(accountFacts("x", undefined, {}, 0)).toMatchObject({ loggedOut: false, plan: null, meters: [] });
});

import { continueOn, limitTitle } from "./DesignCard";

test("out of usage names the window and when it resets", () => {
  const at = new Date(2026, 11, 6, 19, 40).getTime();
  expect(limitTitle("Personal", { window: "five_hour", resetsAt: at / 1000 })).toMatch(/^Personal hit its 5-hour limit \(resets 7:40/);
  expect(limitTitle("Work", { window: "seven_day", resetsAt: null })).toBe("Work hit its weekly limit");
  expect(limitTitle("Work", { window: "other", resetsAt: null })).toBe("Work hit its usage limit");
});

test("it offers to continue on the account with the most left that can design", () => {
  const rows = [
    { account: "default", name: "Personal", available: true, used: 1 },
    { account: "w", name: "Work", available: true, used: 0.3 },
    { account: "t", name: "Team 2", available: true, used: 0.1 },
    { account: "o", name: "Old", available: false, used: 0 },
  ];
  expect(continueOn(rows, "default")?.account).toBe("t");
  expect(continueOn(rows, "t")?.account).toBe("w");
  expect(continueOn(rows.slice(0, 1), "default")).toBeNull();
});
