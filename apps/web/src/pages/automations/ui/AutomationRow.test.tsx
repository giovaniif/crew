import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { type Actions, initial, type State } from "@/entities/yard";
import type { Automation, SessionMeta } from "@/shared/api";
import { AutomationRow } from "./AutomationRow";

const automation = { id: "a1", name: "TEST-patrol", enabled: true, schedule: { kind: "manual" } } as Automation;
const run = { id: "s1", automation: "a1", status: "idle", lastTurn: "interrupted", createdAt: 0, updatedAt: 1000, turnEndedAt: 1000 } as SessionMeta;
const render = (sessions: State["sessions"]) =>
  renderToStaticMarkup(<AutomationRow state={{ ...initial, sessions }} actions={{} as Actions} host="local" a={automation} now={2000} />);

test("an automation whose last run was stopped says so, and one that never ran stays quiet", () => {
  expect(render({ s1: run })).toContain("Stopped ·");
  expect(render({})).not.toContain("No runs yet<");
});
