import type { ReactNode } from "react";
import { AgentAvatar, agentHost, agentStatus, conversationOf, needsOwner, openTasks } from "@/entities/agent";
import { ROW_LABEL, RowMark, type RowState, rowState, type useSeen } from "@/entities/session";
import { type Actions, hostName, hostShownOnline, type State } from "@/entities/yard";
import type { Agent } from "@/shared/api";
import type { SidebarReadAction } from "./SidebarPlacementMenu";

export function agentRowInfo(state: State, agent: Agent, seen: ReturnType<typeof useSeen>) {
  const host = agentHost(agent);
  const online = host === "local" || hostShownOnline(state, host);
  const chat = conversationOf(agent, state.sessions);
  const status = agentStatus(agent, state.sessions, Date.now(), chat ? seen.seenAt(chat.id) : Infinity, online ? undefined : hostName(state, host));
  const asks = !!(agent.request?.cwd || agent.request?.permission || agent.request?.slack) || !!chat?.needsYou;
  const unread = !!chat && seen.isUnread(chat.id);
  const tasks = openTasks(agent, state.sessions);
  const own: RowState = chat ? rowState(chat, seen.seenAt(chat.id), online, unread) : online ? "idle" : "offline";
  const mark = !online ? own : asks || tasks.some((t) => needsOwner(t.state)) ? "approval" : tasks.length && own === "idle" ? "working" : own;
  const where = host === "local" ? "" : `On ${hostName(state, host)}`;
  const detail = [agent.about, where, asks ? "Asks you for something" : unread ? "Unread" : status.text].filter(Boolean).join(" · ");
  return { host, online, chat, asks, unread, mark, where, detail };
}

export function AgentRow({
  state,
  actions,
  agent,
  active,
  seen,
  menu,
}: {
  state: State;
  actions: Actions;
  agent: Agent;
  active: boolean;
  seen: ReturnType<typeof useSeen>;
  menu(read?: SidebarReadAction): ReactNode;
}) {
  const { online, chat, asks, unread, mark, where, detail } = agentRowInfo(state, agent, seen);
  const marked = unread || mark === "answered";
  return (
    <div className="session-item agent-item">
      <button
        type="button"
        className={`session-row agent-row ${active ? "active" : ""} ${online ? "" : "offline"} ${mark === "answered" || mark === "unread" ? "unread" : ""}`}
        title={detail}
        onClick={() => {
          if (chat) seen.markRead(chat.id);
          actions.go({ page: "agent", id: agent.id });
        }}
      >
        <span className="row-engine row-agent-face">
          <AgentAvatar agent={agent} size="sm" busy={mark === "working"} />
          <RowMark state={mark} />
        </span>
        <span className="session-text">
          <span className="session-title">{agent.name}</span>
          <span className="sr-only">
            {" · "}
            <span className={`row-status row-status-${mark}`}>{asks ? "Asks you for something" : ROW_LABEL[mark]}</span>
            {where && ` · ${where}`}
          </span>
        </span>
      </button>
      {menu(
        chat
          ? {
              marked,
              toggle: () => (marked ? seen.markRead(chat.id) : seen.markUnread(chat.id)),
            }
          : undefined,
      )}
    </div>
  );
}
