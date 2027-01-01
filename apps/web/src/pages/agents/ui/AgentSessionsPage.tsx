import { useEffect, useState } from "react";
import { activePlaces, agentHost, isTaskOf, TASK_LABEL, taskState } from "@/entities/agent";
import { queueWait, resourceText } from "@/entities/host";
import { prLink, shortLabel } from "@/entities/pull-request";
import { STATUS_LABEL } from "@/entities/session";
import { slackSource } from "@/entities/slack";
import { type Actions, hostOnline, type State } from "@/entities/yard";
import { hostOf, type SessionMeta, type SlackPlace } from "@/shared/api";
import { useNow } from "@/shared/lib";
import { BackButton, Group, HeaderMenu, MenuAction, Page, Row } from "@/shared/ui";
import { AgentsPage } from "./AgentsPage";

function CreatedPrs({ actions, session, online }: { actions: Actions; session: SessionMeta; online: boolean }) {
  const [result, setResult] = useState<string[] | { error: string }>();
  const { id, turnEndedAt } = session;
  useEffect(() => {
    if (!online) return;
    let current = true;
    void actions.createdPrs(id).then((links) => {
      if (current) setResult(links);
    });
    return () => {
      current = false;
    };
  }, [actions, id, online, turnEndedAt]);

  if (!result) return null;
  if (!Array.isArray(result))
    return (
      <span className="small muted" title={result.error}>
        Pull requests unavailable
      </span>
    );
  if (!result.length) return null;
  return (
    <span className="task-prs" aria-label="Pull requests opened by this session">
      {result.map((url) => {
        const link = prLink(url);
        return (
          link && (
            <a key={link.url} className="session-pr-link" href={link.url} target="_blank" rel="noreferrer">
              {shortLabel(link)}
            </a>
          )
        );
      })}
    </span>
  );
}

function TaskEntry({ state, actions, session, place, now }: { state: State; actions: Actions; session: SessionMeta; place?: SlackPlace; now: number }) {
  const [starting, setStarting] = useState(false);
  const hostId = hostOf(session);
  const online = state.connected && hostOnline(state, hostId);
  const host = online ? state.host[hostId] : undefined;
  const usage = host?.sessions?.find((row) => row.id === session.id);
  const queued = session.status === "queued";
  useEffect(() => {
    setStarting(false);
  }, [queued, online, state.errorCount]);
  const busy = session.status === "running" || !!session.background?.length;
  const wait = queueWait(session, now);
  const stuck = wait?.stuck;
  const reason = host?.pressure || host?.queued?.find((row) => row.id === session.id)?.reason;
  const source = slackSource(state, session, place);
  const title = place?.name ?? session.title;
  const doing = taskState(session);

  const label = doing
    ? TASK_LABEL[doing]
    : session.status === "error"
      ? STATUS_LABEL.error
      : session.lastTurn === "failed"
        ? "Failed"
        : session.lastTurn === "interrupted"
          ? "Stopped"
          : "Finished";
  const warn = !!stuck || session.status === "needs_approval";
  return (
    <Row
      label={title}
      icon={<span className={`dot dot-${session.status}`} />}
      title={title}
      openLabel={`Open ${title}`}
      onOpen={() => actions.go({ page: "session", id: session.id })}
      detail={
        <>
          <span className={warn ? "warn" : undefined}>
            {[label, stuck && "Stuck", session.archived && "Archived", !online && "Offline"].filter(Boolean).join(" · ")}
          </span>
          {wait && ` · ${wait.text}`}
          {queued && ` · ${reason ?? "Waiting for host capacity"}`}
          {!queued && usage && ` · ${resourceText(usage)}`}
          {session.priorityPressure && <span className="warn"> · Started under pressure: {session.priorityPressure}</span>}
        </>
      }
    >
      {!queued && <CreatedPrs actions={actions} session={session} online={online} />}
      {queued && (
        <button
          type="button"
          className="btn"
          disabled={starting || !online || !host?.queued?.some((row) => row.id === session.id)}
          onClick={() => {
            setStarting(true);
            actions.startNow(session.id);
          }}
        >
          Start anyway
        </button>
      )}
      {(busy || (session.status === "needs_approval" && !session.slackAccess)) && (
        <button type="button" className="btn" disabled={!online} onClick={() => actions.interrupt(session.id)}>
          Stop
        </button>
      )}
      <HeaderMenu label={`More for ${title}`}>
        {(close) => (
          <>
            {source && (
              <a className="picker-item menu-item" role="menuitem" href={source} target={source.startsWith("#") ? undefined : "_blank"} rel="noreferrer">
                Open in Slack
              </a>
            )}
            {online && (
              <>
                <MenuAction
                  onPick={() => {
                    close();
                    actions.setPinned(session.id, !session.pinned);
                  }}
                >
                  {session.pinned ? "Unpin from sidebar" : "Pin to sidebar"}
                </MenuAction>
                <MenuAction
                  onPick={() => {
                    close();
                    actions.setArchived(session.id, !session.archived);
                  }}
                >
                  {session.archived ? "Restore" : "Archive"}
                </MenuAction>
              </>
            )}
            {!online && !source && <span className="page-row muted small">Its host is offline</span>}
          </>
        )}
      </HeaderMenu>
    </Row>
  );
}

export function AgentSessionsPage({ state, actions, id }: { state: State; actions: Actions; id: string }) {
  const now = useNow(1000);
  const [showArchived, setShowArchived] = useState(false);
  const agent = state.agents.find((row) => row.id === id);
  if (!agent) return <AgentsPage state={state} actions={actions} />;

  const places = new Map(activePlaces(state, agent).map((place) => [place.sessionId, place]));
  const list = Object.values(state.sessions)
    .filter((session) => hostOf(session) === agentHost(agent) && session.id !== agent.chat && (isTaskOf(session, agent) || places.has(session.id)))
    .sort((a, b) => Number(!taskState(a)) - Number(!taskState(b)) || b.updatedAt - a.updatedAt);
  const active = list.filter((session) => !session.archived);
  const archived = list.filter((session) => session.archived);
  const rows = (sessions: SessionMeta[]) =>
    sessions.map((session) => <TaskEntry key={session.id} state={state} actions={actions} session={session} place={places.get(session.id)} now={now} />);

  return (
    <Page title="Tasks" back={<BackButton label={agent.name} onClick={() => actions.go({ page: "agent", id })} />}>
      {active.length > 0 && <Group>{rows(active)}</Group>}
      {!active.length && (
        <p className="page-empty" role="status">
          {list.length ? "All tasks are archived." : `No tasks yet. Ask ${agent.name} for something and it shows here while it works.`}
        </p>
      )}
      {archived.length > 0 && (
        <Group
          title="Archived"
          action={
            <button type="button" className="btn-text" aria-expanded={showArchived} onClick={() => setShowArchived(!showArchived)}>
              {showArchived ? "Hide" : `Show ${archived.length}`}
            </button>
          }
        >
          {showArchived && rows(archived)}
        </Group>
      )}
    </Page>
  );
}
