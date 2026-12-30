import { expect, test } from "bun:test";
import type { SessionMeta, SlackPlace } from "@/shared/api";
import { joinedMessage, moveTargets, sessionPlace } from "./places";

const session = (id: string, more: Partial<SessionMeta> = {}) => ({ id, slackPlace: `T/C/${id}`, archived: false, ...more }) as SessionMeta;
const place = (key: string, sessionId: string, at = 1): SlackPlace => ({ key, agentId: "g1", sessionId, name: key, at });

test("a conversation that took in more messages keeps the place it started from", () => {
  const places = [place("T/C/2", "1", 2), place("T/C/1", "1", 1)];
  expect(sessionPlace(places, session("1"))?.key).toBe("T/C/1");
  expect(sessionPlace(places, session("1", { slackPlace: undefined }))?.key).toBe("T/C/2");
  expect(sessionPlace(places, session("3"))).toBeUndefined();
});

test("only a message Crew added, and that is still here, can move", () => {
  const origin = { kind: "slack", placeKey: "T/C/2", joined: "same disk" };
  expect(joinedMessage(origin, session("1", { morePlaces: ["T/C/2"] }))).toEqual({ key: "T/C/2", why: "same disk" });
  expect(joinedMessage(origin, session("1"))).toBeNull();
  expect(joinedMessage({ kind: "slack", placeKey: "T/C/2" }, session("1", { morePlaces: ["T/C/2"] }))).toBeNull();
  expect(joinedMessage(undefined, session("1"))).toBeNull();
});

test("a message moves to open conversations of the same channel, the latest first", () => {
  const sessions = { "1": session("1"), "2": session("2"), "3": session("3"), "4": session("4", { archived: true }), "5": session("5") };
  const places = [
    place("T/C/1", "1"),
    place("T/C/2", "2", 2),
    place("T/C/3", "3", 3),
    place("T/C/4", "4", 4),
    place("T/D/5", "5", 5),
    place("T/C/6", "gone", 6),
  ];
  expect(moveTargets(places, sessions, "1", "T/C/9").map((p) => p.sessionId)).toEqual(["3", "2"]);
});
