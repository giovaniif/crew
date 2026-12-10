import { expect, test } from "bun:test";
import { mateThreads, placeLabel, placeRoute } from "./mateThreads";
import type { SlackPlace } from "./protocol";

const place = (key: string, agentId: string, at: number, name = "#eng-alerts"): SlackPlace => ({ key, agentId, sessionId: `s-${key}`, name, at });

test("a mate's threads are its places, newest first", () => {
  const places = [place("T1/C1/1.1", "oncall", 5), place("T1/C1/2.2", "reviewer", 9), place("T1/C1/3.3", "oncall", 7)];
  expect(mateThreads(places, "oncall").map((p) => p.key)).toEqual(["T1/C1/3.3", "T1/C1/1.1"]);
  expect(mateThreads(places, "nobody")).toEqual([]);
  expect(mateThreads(undefined, "oncall")).toEqual([]);
});

test("a place opens its Slack thread, and reads as one", () => {
  expect(placeRoute(place("T1/C1/1.1", "oncall", 1))).toEqual({ page: "slack", team: "T1", channel: "C1", thread: "1.1" });
  expect(placeRoute(place("T1/C1", "oncall", 1))).toEqual({ page: "slack", team: "T1", channel: "C1" });
  expect(placeRoute(place("", "oncall", 1))).toBeNull();
  expect(placeLabel(place("T1/C1/1.1", "oncall", 1))).toBe("#eng-alerts · thread");
  expect(placeLabel(place("T1/C1", "oncall", 1))).toBe("#eng-alerts");
});
