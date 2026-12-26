import { type ReactNode, useState } from "react";
import { agentHost, hasSlackSessions } from "@/entities/agent";
import { type Actions, hostName, hostOnline, type State } from "@/entities/yard";
import { AgentAbout, AgentFaceButton, AgentName } from "@/features/edit-agent";
import { SlackSetup } from "@/features/slack-setup";
import type { Agent } from "@/shared/api";
import { Cloud, HeaderMenu, HeaderMenuItem, MenuButton, PENCIL, SLACK_MARK } from "@/shared/ui";

export function AgentBar({
  state,
  agent,
  actions,
  host = agentHost(agent),
  busy = false,
  menu,
  end,
  children,
}: {
  state: State;
  agent: Agent;
  actions: Actions;
  host?: string;
  busy?: boolean;
  menu?(close: () => void): ReactNode;
  end?: ReactNode;
  children?: ReactNode;
}) {
  const [slackOpen, setSlackOpen] = useState(false);
  const slack = state.slack?.agentApps?.[agent.id];
  const slackLabel = slack?.step === "ready" ? "Slack settings" : slack ? "Finish Slack" : "Add to Slack";
  return (
    <header className="bar agent-bar">
      <MenuButton />
      <AgentFaceButton actions={actions} agent={agent} size="sm" busy={busy} />
      <div className="bar-title">
        <h1 className="agent-bar-name">
          <AgentName state={state} actions={actions} agent={agent} />
        </h1>
        {(agent.about || host !== "local") && (
          <div className="bar-meta">
            {agent.about && (
              <span className="agent-bar-about">
                <AgentAbout actions={actions} agent={agent} />
              </span>
            )}
            {host !== "local" && (
              <span className="bar-host">
                <Cloud size={13} />
                <span title={hostName(state, host)}>
                  {hostName(state, host)}
                  {!hostOnline(state, host) && " · offline"}
                </span>
              </span>
            )}
          </div>
        )}
      </div>
      {children}
      <HeaderMenu label="Mate actions">
        {(close) => {
          const then = (act: () => void) => () => {
            close();
            act();
          };
          return (
            <>
              {menu?.(close)}
              <HeaderMenuItem icon={PENCIL} onClick={then(() => actions.go({ page: "agentEdit", id: agent.id }))}>
                Edit mate
              </HeaderMenuItem>
              {hasSlackSessions(state, agent) && (
                <HeaderMenuItem icon={SLACK_MARK} onClick={then(() => actions.go({ page: "agentSessions", id: agent.id }))}>
                  Slack sessions
                </HeaderMenuItem>
              )}
              <HeaderMenuItem icon={SLACK_MARK} onClick={then(() => setSlackOpen(true))}>
                {slackLabel}
              </HeaderMenuItem>
            </>
          );
        }}
      </HeaderMenu>
      {end}
      {slackOpen && <SlackSetup state={state} actions={actions} agent={agent} onClose={() => setSlackOpen(false)} />}
    </header>
  );
}
