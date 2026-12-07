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
  const ordered = Object.values(sessions).sort((a, b) => a.createdAt - b.createdAt);
  const byKey = new Map(ordered.flatMap((s) => s.handoffKey ? [[s.handoffKey, s]] as const : []));
  const links = new Map<string, SessionMeta[]>();
  const add = (from: string, to: SessionMeta) => {
    const matches = links.get(from);
    if (matches) matches.push(to);
    else links.set(from, [to]);
  };
  for (const candidate of ordered) {
    if (candidate.parent) add(candidate.parent, candidate);
    const source = candidate.handoffFrom && byKey.get(candidate.handoffFrom);
    if (source) {
      // Handover links are independent of the manually edited parent tree.
      add(source.id, candidate);
      add(candidate.id, source);
    }
  }
  const seen = new Set<string>();
  const result: SessionMeta[] = [];
  const visit = (current: SessionMeta) => {
    if (seen.has(current.id)) return;
    seen.add(current.id);
    result.push(current);
    for (const next of links.get(current.id) ?? []) {
      const root = ancestors(next, sessions).at(-1);
      if (root) visit(sessions[root]);
      visit(next);
    }
  };
  const root = ancestors(session, sessions).at(-1);
  visit(root ? sessions[root] : session);
  return result;
}

function relationship(session: SessionMeta, linked: SessionMeta) {
  if (session.id === linked.id) return "Current";
  if (session.handoffFrom && session.handoffFrom === linked.handoffKey) return "Handover source";
  if (session.handoffKey && session.handoffKey === linked.handoffFrom) return "Handover continuation";
  if (session.parent === linked.id) return "Parent";
  if (linked.parent === session.id) return "Child";
}

function SessionLink({ session, detail, current, host, onClick }: { session: SessionMeta; detail?: string; current?: boolean; host?: string; onClick(): void }) {
  const labels = [ENGINE_NAME[session.engine], detail, host, session.archived ? "Archived" : undefined].filter(Boolean).join(" · ");
  return (
    <button className="picker-item session-link" aria-current={current || undefined} onClick={onClick}>
      <span className="session-link-title"><EngineIcon engine={session.engine} />{session.title}</span>
      <small className="muted">{labels}</small>
    </button>
  );
}

export function SessionLinks({ session, sessions, actions, online, icon, hostName }: {
  session: SessionMeta;
  sessions: Record<string, SessionMeta>;
  actions: Actions;
  online: boolean;
  icon: ReactNode;
  hostName(id: string): string;
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [mode, setMode] = useState<"closed" | "links" | "parent">("closed");
  const [query, setQuery] = useState("");
  const close = () => setMode("closed");
  const linked = mode === "links" ? family(session, sessions) : [];
  const differentHosts = linked.some((s) => hostOf(s) !== hostOf(session));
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
                  detail={relationship(session, s)}
                  host={differentHosts ? hostName(hostOf(s)) : undefined}
                  onClick={() => { close(); actions.go({ page: "session", id: s.id }); }} />
              ))}
              <button className="picker-item" onClick={() => { close(); actions.go({ page: "new", parent: session.id }); }}>New linked session</button>
              {online && session.kind !== "design" && (
                <>
                  <button className="picker-item" onClick={() => { setQuery(""); setMode("parent"); }}>{session.parent ? "Change parent session" : "Link to a parent session"}</button>
                  {session.parent && <button className="picker-item" onClick={() => { actions.linkSession(session.id, null); close(); }}>Unlink from parent</button>}
                  {session.handoffFrom && <button className="picker-item" onClick={() => { actions.unlinkHandover(session.id); close(); }}>Unlink handover</button>}
                </>
              )}
            </div>
          )}
        </AnchoredPopover>
      )}
    </>
  );
}
