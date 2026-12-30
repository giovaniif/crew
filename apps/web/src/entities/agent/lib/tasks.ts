import { type Agent, hostOf, type SessionMeta } from "@/shared/api";
import { agentHost, bareId } from "./identity";
import { threadTitle } from "./threadTitle";

type Mate = Pick<Agent, "id" | "host">;
type Sessions = Record<string, SessionMeta>;

export type TaskState = "approval" | "connector" | "design" | "working" | "background" | "limit" | "line";

export const TASK_LABEL: Record<TaskState, string> = {
  approval: "Needs approval",
  connector: "Needs a connector",
  design: "Asks for a design",
  working: "Working",
  background: "Waiting for its background work",
  limit: "Waiting for Claude's limit",
  line: "Waiting in line",
};

export const isTaskOf = (s: Pick<SessionMeta, "agent" | "task" | "host">, agent: Mate): boolean =>
  !!s.task && !!s.agent && hostOf(s) === agentHost(agent) && bareId(s.agent) === bareId(agent.id);

export function taskState(s: SessionMeta): TaskState | null {
  if (s.archived) return null;
  if (s.status === "needs_approval") return "approval";
  if (s.needsConnector?.some((c) => !c.outcome)) return "connector";
  if (s.needsDesign) return "design";
  if (s.status === "running") return "working";
  if (s.claudeResumeAt) return "limit";
  if (s.status === "queued" || s.pending?.length) return "line";
  if (s.background?.length) return "background";
  return null;
}

export const needsOwner = (state: TaskState | null): boolean => state === "approval" || state === "connector" || state === "design";

export function isQuiet(s: SessionMeta): boolean {
  const asked = s.answering?.length ? s.answering : (s.pending ?? []).map((p) => p.origin);
  return asked.length > 0 && asked.every((o) => o !== undefined && "watched" in o && o.watched === true);
}

export interface OpenTask {
  session: SessionMeta;
  state: TaskState;
}

const ORDER: TaskState[] = ["approval", "connector", "design", "working", "background", "limit", "line"];

export function openTasks(agent: Mate, sessions: Sessions): OpenTask[] {
  return Object.values(sessions)
    .filter((s) => isTaskOf(s, agent))
    .flatMap((session) => {
      const state = taskState(session);
      return state && (needsOwner(state) || !isQuiet(session)) ? [{ session, state }] : [];
    })
    .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.session.createdAt - b.session.createdAt);
}

export function taskTitle(s: Pick<SessionMeta, "title" | "slackPlace">): string {
  return s.slackPlace ? threadTitle({ name: s.title, key: s.slackPlace }).subject : s.title;
}

export interface TaskConnector {
  session: SessionMeta;
  requestId: string;
  service: string;
  reason: string;
}

export function taskConnectors(tasks: OpenTask[], chat?: Pick<SessionMeta, "needsConnector">): TaskConnector[] {
  const asked = new Set((chat?.needsConnector ?? []).filter((c) => !c.outcome).map((c) => c.service.toLowerCase()));
  return tasks.flatMap(({ session }) =>
    (session.needsConnector ?? []).flatMap((c) => {
      const service = c.service.toLowerCase();
      if (c.outcome || asked.has(service)) return [];
      asked.add(service);
      return [{ session, requestId: c.requestId, service: c.service, reason: c.reason ?? "" }];
    }),
  );
}
