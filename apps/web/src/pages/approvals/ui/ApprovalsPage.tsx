import { useState } from "react";
import { sessionPlace, slackSource } from "@/entities/slack";
import { type Actions, hostName, hostOnline, type State } from "@/entities/yard";
import { ApprovalCard, approvalItem, askedFor, type PendingApproval, pendingApprovals, waitedFor } from "@/features/approvals";
import { hostOf } from "@/shared/api";
import type { Route } from "@/shared/config";
import { useNow } from "@/shared/lib";
import { Group, Icon, OUT, Page, Row } from "@/shared/ui";

function openRoute(row: PendingApproval, state: State): Route {
  const agent = row.agent && state.agents.find((a) => a.id === row.agent?.id);
  return agent && agent.chat === row.session.id ? { page: "agent", id: agent.id } : { page: "session", id: row.session.id };
}

function ApprovalRow({
  state,
  actions,
  row,
  now,
  sending,
  onSend,
}: {
  state: State;
  actions: Actions;
  row: PendingApproval;
  now: number;
  sending: boolean;
  onSend(): void;
}) {
  const { session, request } = row;
  const host = hostOf(session);
  const online = state.connected && hostOnline(state, host);
  const place = sessionPlace(state.slack?.places, session);
  const source = row.fromSlack ? slackSource(state, session, place) : undefined;
  const who = row.agent?.name ?? session.title;
  const where = row.agent
    ? (place?.name ?? (session.id === state.agents.find((a) => a.id === row.agent?.id)?.chat ? "Its conversation" : session.title))
    : undefined;
  const asker = session.engine === "codex" ? "Codex" : session.engine === "claude" ? "Claude" : "The mate";
  const reminded = request.reminders ? `Reminded ${request.reminders === 1 ? "once" : `${request.reminders} times`}` : "";
  return (
    <Row
      label={`${who}: ${askedFor(request)}`}
      title={who}
      openLabel={`Open conversation: ${who}`}
      detail={[where, host !== "local" && hostName(state, host), reminded].filter(Boolean).join(" · ")}
      onOpen={() => actions.go(openRoute(row, state))}
      below={
        <div className="approval-answer">
          {request.requestId ? (
            online ? (
              <ApprovalCard
                item={approvalItem(request, sending)}
                asker={row.agent?.name ?? asker}
                onDecide={(requestId, decision, answers) => {
                  onSend();
                  actions.approve(session.id, requestId, decision, answers);
                }}
              />
            ) : (
              <span className="small muted">{hostName(state, host)} is offline: answer it once it is back.</span>
            )
          ) : (
            <span className="small muted">This host runs an older Crew: open the conversation to answer it.</span>
          )}
        </div>
      }
    >
      {source && (
        <a className="btn-text page-row-link" href={source} target={source.startsWith("#") ? undefined : "_blank"} rel="noreferrer">
          Open in Slack <Icon d={OUT} size={11} />
        </a>
      )}
      <span className="small warn" title={new Date(request.at).toLocaleString()}>
        Waiting {waitedFor(request.at, now)}
      </span>
    </Row>
  );
}

export function ApprovalsPage({ state, actions }: { state: State; actions: Actions }) {
  const now = useNow(30_000);
  const [sent, setSent] = useState<Set<string>>(new Set());
  const rows = pendingApprovals(state.sessions, state.agents);
  return (
    <Page title="Approvals">
      {rows.length > 0 ? (
        <Group>
          {rows.map((row) => (
            <ApprovalRow
              key={row.key}
              state={state}
              actions={actions}
              row={row}
              now={now}
              sending={sent.has(row.key)}
              onSend={() => setSent((s) => new Set(s).add(row.key))}
            />
          ))}
        </Group>
      ) : (
        <div className="page-blank" role="status">
          <strong>Nothing waits on you.</strong>
          <p className="muted">Commands and edits to allow, questions, and people in Slack who called a mate show up here.</p>
        </div>
      )}
    </Page>
  );
}
