import { agentChoice, agentHost } from "@/entities/agent";
import { accountChoices, DEFAULT_ACCOUNT } from "@/entities/engine";
import { type Actions, accountsOn, modelsOn, type State } from "@/entities/yard";
import type { Agent } from "@/shared/api";
import { HostPicker } from "./HostPicker";
import { PermissionPicker } from "./PermissionPicker";
import { RunPicker } from "./RunPicker";

export function AgentRunPickers({
  state,
  actions,
  agent,
  save,
  onHost,
  speed,
}: {
  state: State;
  actions: Actions;
  agent: Agent;
  save(patch: Partial<Agent>): Promise<string | null>;
  onHost?(host: string): void;
  speed?: { value: string; onChange(value: string): void; nextTurn?: boolean };
}) {
  const host = agentHost(agent);
  const choice = agentChoice(agent, modelsOn(state, host));
  const account = accountChoices(accountsOn(state, host), choice.engine).some((a) => a.id === agent.account) ? agent.account : DEFAULT_ACCOUNT;
  return (
    <>
      {onHost && <HostPicker state={state} value={host} onChange={onHost} onAddHost={() => actions.go({ page: "hosts" })} />}
      <RunPicker
        state={state}
        host={host}
        value={choice}
        account={account}
        speed={speed}
        onChange={(next, id) => {
          if (next.engine === choice.engine && next.model === choice.model && next.effort === choice.effort && id === account) return;
          void save({ ...next, account: id });
        }}
        onManage={() => actions.go({ page: "subscriptions" })}
      />
      <PermissionPicker
        engine={choice.engine}
        value={agent.permission}
        onChange={(permission) => permission !== agent.permission && void save({ permission })}
      />
    </>
  );
}
