import { expect, test } from "bun:test";
import type { Agent, SessionMeta, SlackView } from "@/shared/api";
import { activePlaces } from "./places";

test("a conversation that took in more Slack messages is listed once, by the one that started it, at its latest time", () => {
  const agent = { id: "g1", host: "local" } as Agent;
  const place = (key: string, sessionId: string, at: number) => ({ key, agentId: "g1", sessionId, name: key, at });
  const slack = { places: [place("T/C/3", "s1", 30), place("T/C/2", "s2", 20), place("T/C/1", "s1", 10)] } as unknown as SlackView;
  const sessions = {
    s1: { id: "s1", host: "local", slackPlace: "T/C/1", morePlaces: ["T/C/3"] } as SessionMeta,
    s2: { id: "s2", host: "local", slackPlace: "T/C/2" } as SessionMeta,
  };
  expect(activePlaces({ slack, sessions }, agent).map((p) => [p.key, p.at])).toEqual([
    ["T/C/2", 20],
    ["T/C/1", 30],
  ]);
});
