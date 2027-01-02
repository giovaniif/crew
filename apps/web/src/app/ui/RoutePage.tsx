import type { RefObject } from "react";
import { PeekScope } from "@/entities/pull-request";
import type { useSeen } from "@/entities/session";
import type { Actions, State } from "@/entities/yard";
import { MobileSetupButton } from "@/features/mobile-setup";
import { AgentView } from "@/pages/agent";
import { AgentForm } from "@/pages/agent-form";
import { AgentSessionsPage, AgentsPage, NewAgentRedirect } from "@/pages/agents";
import { ApprovalsPage } from "@/pages/approvals";
import { ArchivedSessionsPage } from "@/pages/archived-sessions";
import { AutomationForm, AutomationsPage } from "@/pages/automations";
import { BrowserPage } from "@/pages/browser";
import { ComputerPage } from "@/pages/computer";
import { ConnectorsPage } from "@/pages/connectors";
import { NewSession } from "@/pages/new-session";
import { PreviewPage } from "@/pages/preview";
import { ReviewPage } from "@/pages/review";
import { SettingsPage } from "@/pages/settings";
import { SlackConversationPage } from "@/pages/slack";
import type { SessionMeta } from "@/shared/api";
import { inSettings } from "@/shared/config";
import { Icon, MenuButton, Page, PLUG } from "@/shared/ui";
import { SessionView } from "@/widgets/session-view";

export function RoutePage({
  state,
  actions,
  personal,
  seen,
  archived,
  markFor,
  draggedSession,
  onUsageAccount,
}: {
  state: State;
  actions: Actions;
  personal: boolean;
  seen: ReturnType<typeof useSeen>;
  archived: SessionMeta[];
  markFor: Parameters<typeof SlackConversationPage>[0]["markFor"];
  draggedSession: RefObject<string | null>;
  onUsageAccount: Parameters<typeof NewSession>[0]["onUsageAccount"];
}) {
  const { route } = state;
  const editedAgent = route.page === "agentEdit" ? state.agents.find((a) => a.id === route.id) : undefined;
  return (
    <>
      {route.page === "new" && (
        <>
          <header className="bar new-bar">
            <MenuButton />
            <h2 className="label-narrow">New session</h2>
            <span className="spacer" />
            <button type="button" className="btn-icon new-connectors-shortcut" aria-label="Connectors" onClick={() => actions.go({ page: "connectors" })}>
              <Icon d={PLUG} size={17} />
            </button>
            <MobileSetupButton mobile={state.mobile} hostMobile={state.hostMobile} open={() => actions.go({ page: "settings", section: "phone" })} />
          </header>
          {route.parent && !state.sessions[route.parent] ? (
            <p className="new muted">{state.connected ? "Parent session unavailable." : "Loading parent session…"}</p>
          ) : (
            <NewSession
              key={route.parent ?? "new"}
              parent={route.parent ? state.sessions[route.parent] : undefined}
              state={state}
              actions={actions}
              onUsageAccount={onUsageAccount}
            />
          )}
        </>
      )}
      {route.page === "agents" && <AgentsPage state={state} actions={actions} />}
      {route.page === "agent" &&
        (state.agents.some((a) => a.id === route.id) ? (
          <AgentView state={state} actions={actions} id={route.id} />
        ) : (
          <AgentsPage state={state} actions={actions} />
        ))}
      {route.page === "agentSessions" && <AgentSessionsPage key={route.id} state={state} actions={actions} id={route.id} />}
      {route.page === "agentEdit" &&
        (route.id === "new" ? (
          <NewAgentRedirect state={state} actions={actions} />
        ) : editedAgent ? (
          <AgentForm key={route.id} state={state} actions={actions} agent={editedAgent} />
        ) : (
          <AgentsPage state={state} actions={actions} />
        ))}
      {route.page === "archivedSessions" && <ArchivedSessionsPage state={state} actions={actions} seen={seen} sessions={archived} />}
      {inSettings(route) && <SettingsPage state={state} actions={actions} />}
      {route.page === "automations" && <AutomationsPage state={state} actions={actions} />}
      {route.page === "approvals" && <ApprovalsPage state={state} actions={actions} />}
      {route.page === "slack" && !personal && state.slack && (
        <Page title="Slack">
          <div className="page-blank">
            <strong>Your own Slack is off on this Crew</strong>
            <p className="muted">Your mates still answer people who mention them in Slack.</p>
            <button type="button" className="btn" onClick={() => actions.go({ page: "agents" })}>
              Open mates
            </button>
          </div>
        </Page>
      )}
      {route.page === "slack" && personal && (
        <SlackConversationPage
          key={`${route.team}/${route.channel}`}
          state={state}
          actions={actions}
          team={route.team}
          channel={route.channel}
          thread={route.thread}
          focus={route.focus}
          work={route.work}
          markFor={markFor}
          renderWork={(meta) => (
            <PeekScope sessionId={meta.id} peek={actions.peekPr}>
              <SessionView key={meta.id} meta={meta} state={state} actions={actions} embedded />
            </PeekScope>
          )}
        />
      )}
      {route.page === "connectors" && <ConnectorsPage state={state} actions={actions} />}
      {route.page === "computer" && <ComputerPage state={state} actions={actions} />}
      {route.page === "browser" && <BrowserPage state={state} actions={actions} />}
      {route.page === "preview" && <PreviewPage key={route.port} state={state} actions={actions} port={route.port} path={route.path} />}
      {route.page === "automation" &&
        (route.id === "new" || state.automations[route.host]?.some((a) => a.id === route.id) ? (
          <AutomationForm key={`${route.host}/${route.id}`} state={state} actions={actions} host={route.host} id={route.id} />
        ) : (
          <AutomationsPage state={state} actions={actions} />
        ))}
      {route.page === "review" && state.sessions[route.id] && (
        <ReviewPage key={route.id} meta={state.sessions[route.id]} state={state} actions={actions} menu={<MenuButton />} />
      )}
      {route.page === "session" && state.sessions[route.id] && (
        <PeekScope sessionId={route.id} peek={actions.peekPr}>
          <SessionView key={route.id} meta={state.sessions[route.id]} state={state} actions={actions} draggedSession={draggedSession} />
        </PeekScope>
      )}
    </>
  );
}
