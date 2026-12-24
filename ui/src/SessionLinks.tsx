import { useState } from "react";
import { EngineIcon } from "./EngineIcon";
import { ENGINE_NAME } from "./engines";
import type { SessionMeta } from "./protocol";
import { type Actions, hostOf } from "./store";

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
  const byKey = new Map(ordered.flatMap((s) => (s.handoffKey ? ([[s.handoffKey, s]] as const) : [])));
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

export function canLinkSession(child: SessionMeta, parent: SessionMeta, sessions: Record<string, SessionMeta>) {
  return (
    child.id !== parent.id &&
    child.parent !== parent.id &&
    child.kind !== "design" &&
    !child.agent &&
    !parent.agent &&
    hostOf(child) === hostOf(parent) &&
    !ancestors(parent, sessions).includes(child.id)
  );
}

function SessionLink({ session, detail, host, onClick }: { session: SessionMeta; detail?: string; host?: string; onClick(): void }) {
  const labels = [ENGINE_NAME[session.engine], detail, host, session.archived ? "Archived" : undefined].filter(Boolean).join(" · ");
  return (
    <button type="button" className="picker-item menu-item session-link" role="menuitem" onClick={onClick}>
      <EngineIcon engine={session.engine} />
      <span className="session-link-label">
        <span className="menu-label">{session.title}</span>
        <small className="muted">{labels}</small>
      </span>
    </button>
  );
}

export function SessionLinkMenu({
  session,
  sessions,
  actions,
  online,
  close,
  back,
  hostName,
}: {
  session: SessionMeta;
  sessions: Record<string, SessionMeta>;
  actions: Actions;
  online: boolean;
  close(): void;
  back?(): void;
  hostName(id: string): string;
}) {
  const [choosingParent, setChoosingParent] = useState(false);
  const [query, setQuery] = useState("");
  const linked = choosingParent ? [] : family(session, sessions).filter((s) => s.id !== session.id);
  const showHosts = linked.some((s) => hostOf(s) !== hostOf(session));
  const candidates = choosingParent
    ? Object.values(sessions)
        .filter(
          (s) => canLinkSession(session, s, sessions) && `${s.title} ${ENGINE_NAME[s.engine]}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
        )
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 30)
    : [];

  return choosingParent ? (
    <>
      <div className="row-menu-form">
        <input
          className="field"
          autoFocus
          aria-label="Find a parent session"
          placeholder="Find a parent session"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {candidates.map((s) => (
        <SessionLink
          key={s.id}
          session={s}
          onClick={() => {
            actions.linkSession(session.id, s.id);
            close();
          }}
        />
      ))}
      {!candidates.length && <div className="row-menu-note">No matching sessions on this host.</div>}
      <button type="button" className="picker-item menu-item" role="menuitem" onClick={() => setChoosingParent(false)}>
        Back to linked sessions
      </button>
    </>
  ) : (
    <>
      <div className="row-menu-note">Linked sessions</div>
      {linked.map((s) => (
        <SessionLink
          key={s.id}
          session={s}
          detail={relationship(session, s)}
          host={showHosts ? hostName(hostOf(s)) : undefined}
          onClick={() => {
            close();
            actions.go({ page: "session", id: s.id });
          }}
        />
      ))}
      {linked.length > 0 && <div className="menu-divider" />}
      {online && (
        <button
          type="button"
          className="picker-item menu-item"
          role="menuitem"
          onClick={() => {
            close();
            actions.go({ page: "new", parent: session.id });
          }}
        >
          New linked session
        </button>
      )}
      {online && session.kind !== "design" && (
        <>
          <button
            type="button"
            className="picker-item menu-item"
            role="menuitem"
            onClick={() => {
              setQuery("");
              setChoosingParent(true);
            }}
          >
            {session.parent ? "Change parent session…" : "Link to a parent session…"}
          </button>
          {session.parent && (
            <button
              type="button"
              className="picker-item menu-item"
              role="menuitem"
              onClick={() => {
                actions.linkSession(session.id, null);
                close();
              }}
            >
              Unlink from parent
            </button>
          )}
          {session.handoffFrom && (
            <button
              type="button"
              className="picker-item menu-item"
              role="menuitem"
              onClick={() => {
                actions.unlinkHandover(session.id);
                close();
              }}
            >
              Unlink handover
            </button>
          )}
        </>
      )}
      {back && (
        <button type="button" className="picker-item menu-item" role="menuitem" onClick={back}>
          Back
        </button>
      )}
    </>
  );
}
