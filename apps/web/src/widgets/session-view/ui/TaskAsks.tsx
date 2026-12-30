import { useState } from "react";
import { type OpenTask, taskConnectors, taskTitle } from "@/entities/agent";
import { ENGINE_NAME } from "@/entities/engine";
import type { Actions, State } from "@/entities/yard";
import { ApprovalCard, approvalItem } from "@/features/approvals";
import { ConnectCard } from "@/features/connect-service";
import type { SessionMeta } from "@/shared/api";

function AskedBy({ session, actions }: { session: SessionMeta; actions: Actions }) {
  return (
    <button type="button" className="task-ref" onClick={() => actions.go({ page: "session", id: session.id })}>
      <span className="task-ref-text">{taskTitle(session)}</span>
    </button>
  );
}

export function TaskAsks({ state, actions, chat, tasks }: { state: State; actions: Actions; chat?: SessionMeta; tasks: OpenTask[] }) {
  const [sent, setSent] = useState<Set<string>>(new Set());
  const requests = tasks.flatMap(({ session }) => (session.waiting ?? []).filter((r) => r.requestId).map((request) => ({ session, request })));
  return (
    <>
      {requests.map(({ session, request }) => {
        const key = `${session.id}:${request.requestId}`;
        return (
          <div key={key} className="task-ask" role="group" aria-label={`${taskTitle(session)} waits for you`}>
            <AskedBy session={session} actions={actions} />
            <ApprovalCard
              item={approvalItem(request, sent.has(key))}
              asker={ENGINE_NAME[session.engine]}
              onDecide={(id, decision, answers) => {
                setSent((s) => new Set(s).add(key));
                actions.approve(session.id, id, decision, answers);
              }}
            />
          </div>
        );
      })}
      {taskConnectors(tasks, chat).map(({ session, requestId, service, reason }) => (
        <div key={requestId} className="task-ask" role="group" aria-label={`${taskTitle(session)} needs ${service}`}>
          <AskedBy session={session} actions={actions} />
          <ConnectCard item={{ kind: "connector", key: requestId, requestId, service, reason }} meta={session} state={state} actions={actions} />
        </div>
      ))}
    </>
  );
}
