import { AgentAvatar, type AgentTone, agentHost, agentStatus, conversationOf, handleOf, hasTasks } from "@/entities/agent";
import { type Actions, hostName, hostOnline, type State } from "@/entities/yard";
import type { Agent } from "@/shared/api";
import { Cloud, Icon, PENCIL, Row, SLACK_MARK } from "@/shared/ui";

const STATUS_CLASS: Record<AgentTone, string> = {
  live: "status-live",
  approval: "status-approval",
  needsYou: "status-approval",
  answered: "status-answered",
  ok: "muted",
  bad: "status-bad",
  quiet: "muted",
  offline: "status-offline",
};

export function AgentRow({ state, actions, agent, now, seenAt }: { state: State; actions: Actions; agent: Agent; now: number; seenAt(id: string): number }) {
  const host = agentHost(agent);
  const away = host !== "local" && !hostOnline(state, host) ? hostName(state, host) : undefined;
  const chat = conversationOf(agent, state.sessions);
  const status = agentStatus(agent, state.sessions, now, chat ? seenAt(chat.id) : Infinity, away);
  const asks = !!(agent.request?.cwd || agent.request?.permission || agent.request?.slack);
  const asking = asks && !away && status.tone !== "approval";
  const tone: AgentTone = asking ? "needsYou" : status.tone;
  const text = asking ? "Asks you for something" : status.text;
  const handle = handleOf(agent);
  const about = agent.about && handle !== agent.name ? `@${handle} · ${agent.about}` : agent.about;
  const inSlack = state.slack?.agentApps?.[agent.id]?.step === "ready";
  return (
    <Row
      label={agent.name}
      className="mate-row"
      icon={<AgentAvatar agent={agent} busy={tone === "live"} />}
      title={
        <>
          {agent.name}
          <span className="mate-marks muted">
            {inSlack && (
              <span title={`People can @mention ${agent.name} in Slack`}>
                <Icon d={SLACK_MARK} size={11} />
              </span>
            )}
            {host !== "local" && <Cloud size={12} label={`Runs on ${hostName(state, host)}`} />}
          </span>
        </>
      }
      detail={<span title={agent.about || undefined}>{about || (agent.setup ? "Setting up. Tell it what it is for in its conversation." : `@${handle}`)}</span>}
      openLabel={`Message ${agent.name}`}
      onOpen={() => actions.go({ page: "agent", id: agent.id })}
    >
      <span className={`small mate-status ${STATUS_CLASS[tone]}`} title={text}>
        {text}
      </span>
      {hasTasks(state, agent) && (
        <button type="button" className="btn" aria-label={`Tasks of ${agent.name}`} onClick={() => actions.go({ page: "agentSessions", id: agent.id })}>
          Tasks
        </button>
      )}
      <button
        type="button"
        className="btn-icon"
        aria-label={`Edit: ${agent.name}`}
        title="Edit"
        onClick={() => actions.go({ page: "agentEdit", id: agent.id })}
      >
        <Icon d={PENCIL} size={14} />
      </button>
    </Row>
  );
}
