import { useRef, useState, type ReactNode } from "react";
import { AnchoredPopover } from "./AnchoredPopover";
import { EngineIcon } from "./EngineIcon";
import { ENGINE_NAME } from "./engines";
import type { SessionMeta } from "./protocol";
import { hostOf, type Actions } from "./store";

function ancestors(session: SessionMeta, sessions: Record<string, SessionMeta>): string[] {
  const ids: string[] = [];
  const seen = new Set([session.id]);
  let id = session.parent;
  while (id && sessions[id] && !seen.has(id)) {
    ids.push(id);
    seen.add(id);
    id = sessions[id].parent;
  }
  return ids;
}

function family(session: SessionMeta, sessions: Record<string, SessionMeta>): SessionMeta[] {
  const children = new Map<string, SessionMeta[]>();
  for (const candidate of Object.values(sessions).sort((a, b) => a.createdAt - b.createdAt)) {
    if (!candidate.parent) continue;
    const siblings = children.get(candidate.parent) ?? [];
    siblings.push(candidate);
    children.set(candidate.parent, siblings);
  }
  const seen = new Set<string>();
  const result: SessionMeta[] = [];
  const visit = (current: SessionMeta) => {
    if (seen.has(current.id)) return;
    seen.add(current.id);
    result.push(current);
    for (const child of children.get(current.id) ?? []) visit(child);
  };
  const root = ancestors(session, sessions).at(-1);
  visit(root ? sessions[root] : session);
  return result;
}

function SessionLink({ session, detail, current, onClick }: { session: SessionMeta; detail?: string; current?: boolean; onClick(): void }) {
  const labels = [ENGINE_NAME[session.engine], detail, session.archived ? "Archived" : undefined].filter(Boolean).join(" · ");
  return (
    <button className="picker-item session-link" aria-current={current || undefined} onClick={onClick}>
      <span className="session-link-title"><EngineIcon engine={session.engine} />{session.title}</span>
      <small className="muted">{labels}</small>
    </button>
  );
}

export function SessionLinks({ session, sessions, actions, online, icon }: {
  session: SessionMeta;
  sessions: Record<string, SessionMeta>;
  actions: Actions;
  online: boolean;
  icon: ReactNode;
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [mode, setMode] = useState<"closed" | "links" | "parent">("closed");
  const [query, setQuery] = useState("");
  const close = () => setMode("closed");
  const linked = mode === "links" ? family(session, sessions) : [];
  const matches = mode === "parent" ? Object.values(sessions)
    .filter((s) => s.id !== session.id && s.id !== session.parent && hostOf(s) === hostOf(session) &&
      !s.agent && (s.title + " " + ENGINE_NAME[s.engine]).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()) &&
      !ancestors(s, sessions).includes(session.id))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 30) : [];
  return (
    <>
      <button ref={anchor} className="btn-icon session-links-trigger" title="Linked sessions" aria-label="Linked sessions"
        aria-haspopup="dialog" aria-expanded={mode !== "closed"} onClick={() => setMode(mode === "closed" ? "links" : "closed")}>
        {icon}
      </button>
      {mode !== "closed" && (
        <AnchoredPopover anchor={anchor} label={mode === "parent" ? "Link to a parent session" : "Linked sessions"} onClose={close}>
          {mode === "parent" ? (
            <>
              <input className="field session-link-search" autoFocus aria-label="Find a parent session" placeholder="Find a parent session" value={query} onChange={(e) => setQuery(e.target.value)} />
              <div className="choice-menu">
                {matches.map((s) => <SessionLink key={s.id} session={s} onClick={() => { actions.linkSession(session.id, s.id); close(); }} />)}
                {!matches.length && <p className="muted small">No matching sessions on this host.</p>}
                <button className="picker-item" onClick={() => setMode("links")}>Back to linked sessions</button>
              </div>
            </>
          ) : (
            <div className="choice-menu">
              {linked.length > 1 && linked.map((s) => (
                <SessionLink key={s.id} session={s} current={s.id === session.id}
                  detail={s.id === session.id ? "Current" : s.id === session.parent ? "Parent" : s.parent === session.id ? "Child" : undefined}
                  onClick={() => { close(); actions.go({ page: "session", id: s.id }); }} />
              ))}
              <button className="picker-item" onClick={() => { close(); actions.go({ page: "new", parent: session.id }); }}>New linked session</button>
              {online && session.kind !== "design" && (
                <>
                  <button className="picker-item" onClick={() => { setQuery(""); setMode("parent"); }}>{session.parent ? "Change parent session" : "Link to a parent session"}</button>
                  {session.parent && <button className="picker-item" onClick={() => { actions.linkSession(session.id, null); close(); }}>Unlink from parent</button>}
                </>
              )}
            </div>
          )}
        </AnchoredPopover>
      )}
    </>
  );
}
