import { type Actions, hostName, type State } from "@/entities/yard";
import { Group, Icon, Page, PLUS } from "@/shared/ui";
import { useRunClock } from "../model/useRunClock";
import { AutomationRow } from "./AutomationRow";

export function AutomationsPage({ state, actions }: { state: State; actions: Actions }) {
  const now = useRunClock(state.sessions);
  const groups = ["local", ...state.hosts.map((h) => h.id)]
    .map((host) => ({ host, list: state.automations[host] ?? [] }))
    .filter((group) => group.list.length > 0);
  const create = () => actions.go({ page: "automation", host: "local", id: "new" });
  return (
    <Page
      title="Automations"
      action={
        <button type="button" className="btn" onClick={create}>
          <Icon d={PLUS} size={13} />
          New automation
        </button>
      }
    >
      {groups.length === 0 && (
        <div className="page-blank">
          <strong>No automations yet</strong>
          <p className="muted">One starts a session on a schedule, in a worktree of its own. Its runs are listed here, not in the sidebar.</p>
        </div>
      )}
      {groups.map(({ host, list }) => (
        <Group key={host} title={groups.length > 1 || host !== "local" ? hostName(state, host) : undefined}>
          {list.map((a) => (
            <AutomationRow key={a.id} state={state} actions={actions} host={host} a={a} now={now} />
          ))}
        </Group>
      ))}
    </Page>
  );
}
