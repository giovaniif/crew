import type { Agent, Item, SessionMeta, WaitingRequest } from "./protocol";
import { agentOf } from "./agents";

/** One request waiting on the owner, as the Approvals page lists it. */
export interface PendingApproval {
  key: string;
  session: SessionMeta;
  request: WaitingRequest;
  /** The mate that waits, when it is one. */
  agent?: Pick<Agent, "id" | "name">;
  /** A mate's Slack thread, alert or channel: these come first. */
  fromSlack: boolean;
}

/** The mate a session belongs to: its conversation, or one of its Slack places
 *  (tagged with the mate, on the mate's host). */
function mateOf<A extends Pick<Agent, "id" | "chat" | "previous" | "name">>(agents: A[], s: SessionMeta): A | undefined {
  return agentOf(agents, s) ?? (s.agent ? agents.find((a) => a.id === s.agent) : undefined);
}

/** Every request any session waits on, mates' Slack ones first, then the
 *  longest waiting first. A session an older host reports as waiting without
 *  its requests still shows, so nothing that waits is left out. */
export function pendingApprovals<A extends Pick<Agent, "id" | "chat" | "previous" | "name">>(sessions: Record<string, SessionMeta>, agents: A[]): PendingApproval[] {
  const rows: PendingApproval[] = [];
  for (const session of Object.values(sessions)) {
    const requests = session.waiting?.length
      ? session.waiting
      : session.status === "needs_approval" ? [{ requestId: "", at: session.updatedAt }] : [];
    const agent = mateOf(agents, session);
    for (const request of requests) {
      rows.push({
        key: `${session.id}:${request.requestId}`,
        session,
        request,
        ...(agent ? { agent: { id: agent.id, name: agent.name } } : {}),
        fromSlack: !!agent && !!session.slackPlace,
      });
    }
  }
  return rows.sort((a, b) => Number(b.fromSlack) - Number(a.fromSlack) || a.request.at - b.request.at || a.key.localeCompare(b.key));
}

export const approvalCount = (sessions: Record<string, SessionMeta>, agents: Pick<Agent, "id" | "chat" | "previous" | "name">[]): number =>
  pendingApprovals(sessions, agents).length;

/** The thread's approval card for a waiting request, so the page answers it
 *  with the same card and the same op. */
export function approvalItem(request: WaitingRequest, sending: boolean): Extract<Item, { kind: "approval" }> {
  return {
    kind: "approval",
    key: request.requestId,
    requestId: request.requestId,
    approvalKind: request.kind ?? "other",
    title: request.title ?? "",
    detail: request.detail ?? "",
    decision: null,
    ...(request.questions?.length ? { questions: request.questions } : {}),
    ...(sending ? { sending: true } : {}),
  };
}

/** "just now", "12 min", "3 h", "2 d". */
export function waitedFor(at: number, now: number): string {
  const mins = Math.max(0, Math.round((now - at) / 60_000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return mins % 60 && hours < 6 ? `${hours} h ${mins % 60} min` : `${hours} h`;
  return `${Math.floor(hours / 24)} d`;
}

/** What a request asks, in a few words, for the row's heading. */
export function askedFor(request: WaitingRequest): string {
  if (request.kind === "slackAccess") return "Someone in Slack asks it to use its tools";
  if (request.questions?.length) return request.questions.length > 1 ? `${request.questions.length} questions` : "A question";
  if (request.kind === "command") return "Run a command";
  if (request.kind === "edit") return "Change files";
  if (!request.requestId) return "Waiting for you";
  return "Your approval";
}
