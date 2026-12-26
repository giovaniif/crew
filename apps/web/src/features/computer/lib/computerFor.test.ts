import { expect, test } from "bun:test";
import { initial, type State } from "@/entities/yard";
import type { Agent, Automation, SessionMeta } from "@/shared/api";
import { computerFor } from "./computerFor";

const withComputer = (missing: string[]): State => ({ ...initial, connected: true, engines: { local: { computer: { missing } } } });
const state = withComputer([]);
const meta = { id: "s1" } as SessionMeta;

test("a conversation offers the computer only where its agent may use it", () => {
  const mate = (mcp: string[] | null) => ({ id: "g1", mcp }) as Agent;
  expect(computerFor(meta, state)).toBe(true);
  expect(computerFor(meta, state, mate(["crew-computer"]))).toBe(true);
  expect(computerFor(meta, state, mate(null))).toBe(false);
  expect(computerFor({ ...meta, host: "h1" } as SessionMeta, state)).toBe(false);
  expect(computerFor({ ...meta, slackAccess: { id: "U1" } }, state)).toBe(false);
  expect(computerFor(meta, withComputer(["Xvnc"]))).toBe(false);
});

test("an automation's run offers it only when the automation was given it", () => {
  const run = { ...meta, automation: "a1" } as SessionMeta;
  const having = (mcp: string[] | null): State => ({ ...state, automations: { local: [{ id: "a1", mcp } as Automation] } });
  expect(computerFor(run, having(["crew-computer"]))).toBe(true);
  expect(computerFor(run, having(["linear"]))).toBe(false);
  expect(computerFor(run, having(null))).toBe(false);
  expect(computerFor(run, state)).toBe(false);
});
