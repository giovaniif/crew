import { useState } from "react";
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

/** The row menu and the conversation drop target use the same link rules. */
export function canLinkSession(child: SessionMeta, parent: SessionMeta, sessions: Record<string, SessionMeta>) {
  return child.id !== parent.id && child.parent !== parent.id && child.kind !== "design" &&
    !child.agent && !parent.agent && hostOf(child) === hostOf(parent) && !ancestors(parent, sessions).includes(child.id);
}

function SessionLink({ session, detail, onClick }: { session: SessionMeta; detail?: string; onClick(): void }) {
  const labels = [ENGINE_NAME[session.engine], detail, session.archived ? "Archived" : undefined].filter(Boolean).join(" · ");
  return (
    <button className="picker-item menu-item session-link" role="menuitem" onClick={onClick}>
      <EngineIcon engine={session.engine} />
      <span className="session-link-label">
        <span className="menu-label">{session.title}</span>
        <small className="muted">{labels}</small>
      </span>
    </button>
  );
}

export function SessionLinkMenu({ session, sessions, actions, online, close, back }: {
  session: SessionMeta;
  sessions: Record<string, SessionMeta>;
  actions: Actions;
  online: boolean;
  close(): void;
  back(): void;
}) {
  const [choosingParent, setChoosingParent] = useState(false);
  const [query, setQuery] = useState("");
  const linked = choosingParent ? [] : family(session, sessions).filter((s) => s.id !== session.id);
  const candidates = choosingParent ? Object.values(sessions)
    .filter((s) => canLinkSession(session, s, sessions) &&
      (s.title + " " + ENGINE_NAME[s.engine]).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 30) : [];

  return choosingParent ? (
    <>
      <div className="row-menu-form">
        <input className="field" autoFocus aria-label="Find a parent session" placeholder="Find a parent session" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {candidates.map((s) => <SessionLink key={s.id} session={s} onClick={() => { actions.linkSession(session.id, s.id); close(); }} />)}
      {!candidates.length && <div className="row-menu-note">No matching sessions on this host.</div>}
      <button className="picker-item menu-item" role="menuitem" onClick={() => setChoosingParent(false)}>Back to linked sessions</button>
    </>
  ) : (
    <>
      <div className="row-menu-note">Linked sessions</div>
      {linked.map((s) => (
        <SessionLink key={s.id} session={s} detail={s.id === session.parent ? "Parent" : s.parent === session.id ? "Child" : undefined}
          onClick={() => { close(); actions.go({ page: "session", id: s.id }); }} />
      ))}
      {linked.length > 0 && <div className="menu-divider" />}
      {online && <button className="picker-item menu-item" role="menuitem" onClick={() => { close(); actions.go({ page: "new", parent: session.id }); }}>New linked session</button>}
      {online && session.kind !== "design" && (
        <>
          <button className="picker-item menu-item" role="menuitem" onClick={() => { setQuery(""); setChoosingParent(true); }}>{session.parent ? "Change parent session…" : "Link to a parent session…"}</button>
          {session.parent && <button className="picker-item menu-item" role="menuitem" onClick={() => { actions.linkSession(session.id, null); close(); }}>Unlink from parent</button>}
        </>
      )}
      <button className="picker-item menu-item" role="menuitem" onClick={back}>Back</button>
    </>
  );
}
