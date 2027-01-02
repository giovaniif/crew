import { useEffect, useRef, useState } from "react";
import type { SessionMeta } from "@/shared/api";

export type RowState = "working" | "approval" | "connector" | "unread" | "answered" | "failed" | "queued" | "idle" | "offline";

export const ROW_LABEL: Record<RowState, string> = {
  working: "Running",
  approval: "Needs approval",
  connector: "Needs connector",
  answered: "Answered",
  unread: "Unread",
  failed: "Failed",
  queued: "Queued",
  idle: "Idle",
  offline: "Offline",
};

export function rowState(s: SessionMeta, seen: number, online: boolean, unread = false): RowState {
  if (!online) return "offline";
  if (s.status === "running") return "working";
  if (s.status === "needs_approval") return "approval";
  if (s.status === "queued") return "queued";
  if (s.background?.length) return "working";
  if (s.needsConnector?.some((c) => !c.outcome)) return "connector";
  if (unread) return "unread";
  if (s.status === "error") return "failed";
  if (s.turnEndedAt !== undefined && s.turnEndedAt !== null && s.turnEndedAt > seen) {
    if (s.lastTurn === "completed") return "answered";
    if (s.lastTurn === "failed") return "failed";
  }
  return "idle";
}

export type Seen = Record<string, number>;

export function markSeen(seen: Seen, s: SessionMeta, ids: Set<string>): Seen {
  const end = s.turnEndedAt ?? 0;
  if ((seen[s.id] ?? 0) >= end) return seen;
  const next: Seen = {};
  for (const [id, at] of Object.entries(seen)) if (ids.has(id)) next[id] = at;
  next[s.id] = end;
  return next;
}

export const sharesSeen = (s: SessionMeta | undefined): s is SessionMeta & { seenAt: number } => typeof s?.seenAt === "number";

export const seenAt = (s: SessionMeta | undefined, seen: number | undefined, since: number): number => (sharesSeen(s) ? s.seenAt : Math.max(seen ?? 0, since));

export const isUnread = (s: SessionMeta | undefined, seen: number | undefined): boolean => (sharesSeen(s) ? !!s.unread : seen === -1);

export const newlySeen = (s: SessionMeta): boolean => sharesSeen(s) && (!!s.unread || s.seenAt < (s.turnEndedAt ?? 0));

const KEY = "yard.seen";
const SINCE = "yard.seen.since";

function load(): { seen: Seen; since: number } {
  let since = Number(localStorage.getItem(SINCE));
  if (!since) {
    since = Date.now();
    localStorage.setItem(SINCE, String(since));
  }
  try {
    const seen = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return { seen: seen && typeof seen === "object" ? seen : {}, since };
  } catch {
    return { seen: {}, since };
  }
}

const looking = () => document.visibilityState === "visible" && document.hasFocus();

export type TellSeen = (sessionId: string, seen: { turnEndedAt: number } | { unread: true }) => void;

export function useSeen(sessions: Record<string, SessionMeta>, tell: TellSeen, openId: string | null, restoring: string | null = null, connected = true) {
  const [{ seen, since }, set] = useState(load);
  const open = openId ? sessions[openId] : undefined;
  const visiting = openId ?? restoring;
  const previous = useRef(visiting);
  const [front, setFront] = useState(looking);
  const save = (next: Seen) => {
    localStorage.setItem(KEY, JSON.stringify(next));
    set({ seen: next, since });
  };
  const see = (session: SessionMeta) => {
    if (sharesSeen(session)) {
      if (newlySeen(session)) tell(session.id, { turnEndedAt: session.turnEndedAt ?? 0 });
      return;
    }
    const next = markSeen(seen, session, new Set(Object.keys(sessions)));
    if (next !== seen) save(next);
  };
  const read = (id: string) => {
    const session = sessions[id];
    if (session) see(session);
  };
  const unread = (id: string) => {
    if (sharesSeen(sessions[id])) {
      tell(id, { unread: true });
      return;
    }
    const next: Seen = {};
    for (const [key, at] of Object.entries(seen)) if (sessions[key]) next[key] = at;
    next[id] = -1;
    save(next);
  };
  useEffect(() => {
    const update = () => setFront(looking());
    const synced = (e: StorageEvent) => (e.key === KEY || e.key === null) && set(load());
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("storage", synced);
    return () => {
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("storage", synced);
    };
  }, []);
  useEffect(() => {
    if (!connected) return;
    const changed = previous.current !== visiting;
    previous.current = visiting;
    if (!open || !front) return;
    if (isUnread(open, seen[open.id]) && !changed) return;
    see(open);
  }, [visiting, openId, open?.turnEndedAt, front, connected]);
  return {
    seenAt: (id: string) => seenAt(sessions[id], seen[id], since),
    isUnread: (id: string) => isUnread(sessions[id], seen[id]),
    markUnread: unread,
    markRead: read,
  };
}
