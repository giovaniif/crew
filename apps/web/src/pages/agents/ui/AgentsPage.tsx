import { useSeen } from "@/entities/session";
import type { Actions, State } from "@/entities/yard";
import { useNow } from "@/shared/lib";
import { Group, Icon, Page, PLUS } from "@/shared/ui";
import { useNewAgent } from "../model/useNewAgent";
import { AgentRow } from "./AgentRow";

export function AgentsPage({ state, actions }: { state: State; actions: Actions }) {
  const now = useNow(30_000);
  const seen = useSeen(state.sessions, actions.setSeen, null);
  const fresh = useNewAgent(state, actions);
  return (
    <Page
      title="Mates"
      action={
        <button type="button" className="btn" disabled={fresh.making || !state.connected} onClick={() => void fresh.make()}>
          <Icon d={PLUS} size={13} />
          New mate
        </button>
      }
    >
      {fresh.error && (
        <p className="page-error" role="alert">
          {fresh.error}
        </p>
      )}
      {state.agents.length > 0 && (
        <Group>
          {state.agents.map((agent) => (
            <AgentRow key={agent.id} state={state} actions={actions} agent={agent} now={now} seenAt={seen.seenAt} />
          ))}
        </Group>
      )}
      {state.agents.length === 0 && state.connected && (
        <div className="page-blank">
          <strong>No mates yet</strong>
          <p className="muted">Tell a new mate what it is for and it sets itself up. Then type @ and its name in any message, or in Slack.</p>
        </div>
      )}
    </Page>
  );
}
