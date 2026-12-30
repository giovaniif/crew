import { describe, expect, test } from "bun:test";
import type { Agent, SessionMeta } from "@/shared/api";
import { agentOf, agentStatus } from "./agents";
import { isQuiet, openTasks, taskConnectors, taskState, taskTitle } from "./tasks";

const homelab = { id: "homelab", name: "Homelab", host: "local", chat: "chat" } as Agent;
const session = (id: string, more: Partial<SessionMeta> = {}) =>
  ({ id, title: id, host: "local", agent: "homelab", task: {}, status: "idle", createdAt: 1, updatedAt: 1, ...more }) as SessionMeta;
const chat = session("chat", { task: undefined, lastTurn: "completed", turnEndedAt: 1 });
const byId = (...list: SessionMeta[]) => Object.fromEntries(list.map((s) => [s.id, s]));
const waiting = (id: string, origin?: SessionMeta["answering"]) => ({ pending: [{ id, text: "x", at: 1, ...(origin ? { origin: origin[0] } : {}) }] });
const alert = [{ kind: "slack", watched: true }];

describe("A mate's tasks", () => {
  test("open ones come with what they wait for, those that need the owner first", () => {
    const sessions = byId(
      chat,
      session("line", waiting("q")),
      session("run", { status: "running" }),
      session("ask", { status: "needs_approval" }),
      session("limit", { claudeResumeAt: 9 }),
      session("done"),
      session("other", { agent: "reviewer", status: "running" }),
      session("plain", { task: undefined, status: "running" }),
    );
    expect(openTasks(homelab, sessions).map((t) => [t.session.id, t.state])).toEqual([
      ["ask", "approval"],
      ["run", "working"],
      ["limit", "limit"],
      ["line", "line"],
    ]);
  });

  test("an alert stays out until it needs the owner", () => {
    const quiet = session("alert", { status: "running", answering: alert });
    expect(isQuiet(quiet)).toBe(true);
    expect(isQuiet(session("later", waiting("q", alert)))).toBe(true);
    expect(isQuiet(session("mine", { status: "running" }))).toBe(false);
    expect(isQuiet(session("both", { answering: [...alert, { kind: "slack" }] }))).toBe(false);
    expect(openTasks(homelab, byId(quiet))).toEqual([]);
    expect(openTasks(homelab, byId({ ...quiet, status: "needs_approval" }))).toHaveLength(1);
  });

  test("a finished or archived task is not open", () => {
    expect(taskState(session("done", { lastTurn: "completed" }))).toBeNull();
    expect(taskState(session("old", { status: "running", archived: true }))).toBeNull();
    expect(taskState(session("asks", { needsConnector: [{ requestId: "r", service: "Linear" }] }))).toBe("connector");
    expect(taskState(session("asked", { needsConnector: [{ requestId: "r", service: "Linear", outcome: "skipped" }] }))).toBeNull();
  });

  test("a mate on another host finds its tasks, whatever either side calls it", () => {
    const remote = { ...homelab, id: "dev~homelab", host: "dev", chat: "dev~chat" } as Agent;
    const task = session("dev~t", { host: "dev", agent: "homelab", status: "running" });
    expect(openTasks(remote, byId(task))).toHaveLength(1);
    expect(openTasks(homelab, byId(task))).toEqual([]);
    expect(agentOf([homelab, remote], task)).toBe(remote);
  });

  test("the same service is asked for once", () => {
    const linear = (id: string, service = "Linear") => session(id, { needsConnector: [{ requestId: `r-${id}`, service, reason: "Read the ticket" }] });
    const tasks = openTasks(homelab, byId(linear("a"), linear("b", "linear"), linear("c", "Sentry")));
    expect(taskConnectors(tasks).map((c) => [c.requestId, c.reason])).toEqual([
      ["r-a", "Read the ticket"],
      ["r-c", "Read the ticket"],
    ]);
    expect(taskConnectors(tasks, { needsConnector: [{ requestId: "r", service: "Linear" }] }).map((c) => c.requestId)).toEqual(["r-c"]);
  });

  test("its row says what it works on, and that a task needs you", () => {
    const status = (...list: SessionMeta[]) => agentStatus(homelab, byId(chat, ...list), 2);
    expect(status().text).toStartWith("Answered");
    expect(status(session("Fix the login", { status: "running" }))).toMatchObject({ tone: "live", text: "Working on Fix the login" });
    expect(status(session("a", { status: "running" }), session("b", waiting("q"))).text).toBe("Working on 2 tasks");
    expect(status(session("Deploy", { status: "needs_approval" }))).toMatchObject({ tone: "approval", text: "Needs approval · Deploy" });
  });

  test("a Slack task is named by its topic", () => {
    expect(taskTitle({ title: "#ops · thread · *Disk* is full", slackPlace: "T/C/1.1" })).toBe("Disk is full");
    expect(taskTitle({ title: "Fix · thread · x" })).toBe("Fix · thread · x");
  });
});
