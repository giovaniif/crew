import { useState } from "react";
import { AgentAvatar } from "@/entities/agent";
import {
  accountKey,
  accountText,
  type ConnectorAccount,
  connectorOn,
  displayName,
  entryFor,
  pickableConnectors,
  pluginToTurnOff,
  removable,
  type Service,
  ServiceTile,
  STATUS_LABEL,
  shortError,
  targetFor,
} from "@/entities/connector";
import { DEFAULT_ACCOUNT } from "@/entities/engine";
import { type Actions, hostName, mcpAuthKey, mcpKey, type State } from "@/entities/yard";
import type { Engine } from "@/shared/api";
import { CLOCK, ConfirmButton, Dialog, Group, Icon, Row, Switch } from "@/shared/ui";
import { originHost } from "../lib/originHost";
import type { FlowProps } from "../model/flow";
import { AccountMark, OWN } from "./AccountMarks";
import { FlowPanel } from "./FlowPanel";

export function ServiceDialog(
  props: FlowProps & { service: Service; accounts: ConnectorAccount[]; onConnect(account: ConnectorAccount): void; onDone(): void; onRecheck(): void },
) {
  const { service, accounts, state, actions, host, flow } = props;
  const tools = Math.max(0, ...service.entries.map((e) => e.server.tools));
  const origin = service.entries.find((e) => e.server.origin)?.server.origin ?? (service.known?.url ? new URL(service.known.url).origin : undefined);
  const facts = [
    origin && originHost(origin),
    tools > 0 && `${tools} ${tools === 1 ? "tool" : "tools"}`,
    service.entries.some((e) => e.server.appTools > 0) && "shows widgets in the chat",
  ].filter(Boolean);
  return (
    <Dialog
      wide
      title={service.name}
      icon={<ServiceTile service={service} size="md" />}
      detail={facts.join(" · ") || service.about}
      onClose={props.onDone}
      footer={
        <button type="button" className="btn-text" onClick={props.onRecheck}>
          Check again
        </button>
      }
    >
      <Group title={`Accounts on ${hostName(state, host)}`}>
        {accounts.map((a) => (
          <AccountRow
            key={accountKey(a)}
            account={a}
            service={service}
            state={state}
            actions={actions}
            host={host}
            busy={!!flow && flow.phase !== "done"}
            onConnect={() => props.onConnect(a)}
          />
        ))}
        {!accounts.length && <p className="page-row muted">No account has answered yet.</p>}
      </Group>
      {flow && <FlowPanel {...props} />}
      <WhoMayUse service={service} state={state} actions={actions} host={host} />
    </Dialog>
  );
}

function AccountRow({
  account,
  service,
  state,
  actions,
  host,
  busy,
  onConnect,
}: {
  account: ConnectorAccount;
  service: Service;
  state: State;
  actions: Actions;
  host: string;
  busy: boolean;
  onConnect(): void;
}) {
  const entry = entryFor(service, account);
  const target = targetFor(service, account);
  const change = entry ? state.mcpChange[mcpAuthKey(host, account.engine, account.account, entry.server.name)] : undefined;
  const [asking, setAsking] = useState(false);
  const plugin = entry ? pluginToTurnOff(account, entry.server) : null;
  const takeOut = plugin
    ? { label: "Turn off", doing: "Turning off…", asks: `Turn off the ${plugin} plugin for`, confirms: `Confirm turning off the ${plugin} plugin for` }
    : { label: "Remove", doing: "Removing…", asks: `Remove ${service.name} from`, confirms: `Confirm removing ${service.name} from` };
  const status = entry?.server.status;
  const own = account.engine === "crew" || account.account === DEFAULT_ACCOUNT;
  const via = account.signedOut ? "Logged out" : entry ? displayName(entry.server).via : "Not added";
  const error = change?.state === "failed" ? change.error : status === "failed" ? shortError(entry?.server.error) : null;
  return (
    <Row
      label={accountText(account)}
      icon={<AccountMark account={account} size={16} />}
      title={own ? account.engineName : account.name}
      detail={error ? <span className="bad">{error}</span> : account.engine === "crew" ? "Held by Crew" : own ? via : `${account.engineName} · ${via}`}
      below={
        plugin && asking && change?.state !== "removing" ? (
          <span className="muted small">Turns off the whole {plugin} plugin on this account, its skills and other connectors too.</span>
        ) : undefined
      }
    >
      {status && status !== "needs-auth" && !account.signedOut && (
        <span className={`small ${status === "connected" ? "page-status-ok" : status === "failed" ? "bad" : "muted"}`}>{STATUS_LABEL[status] ?? status}</span>
      )}
      {(target?.kind === "auth" || target?.kind === "add") && (
        <button type="button" className="btn" disabled={busy} onClick={onConnect} aria-label={`Connect ${service.name} for ${accountText(account)}`}>
          Connect
        </button>
      )}
      {target?.kind === "open" && (
        <a className="btn" href={target.url} target="_blank" rel="noreferrer">
          Connect on ChatGPT
        </a>
      )}
      {target?.kind === "retry" && (
        <button type="button" className="btn" onClick={() => actions.mcpReconnect(host, account.engine, account.account, target.server)}>
          Retry
        </button>
      )}
      {entry &&
        (plugin || removable(entry.server)) &&
        (change?.state === "removing" ? (
          <span className="muted small">{takeOut.doing}</span>
        ) : (
          <ConfirmButton
            confirm="Confirm"
            label={`${takeOut.asks} ${accountText(account)}`}
            confirmLabel={`${takeOut.confirms} ${accountText(account)}`}
            onArmed={setAsking}
            onConfirm={() => actions.mcpRemove(host, account.engine, account.account, entry.server.name)}
          >
            {takeOut.label}
          </ConfirmButton>
        ))}
    </Row>
  );
}

const accountOfRun = (engine: Engine, account: string | undefined) =>
  OWN.includes(engine) ? { engine, account: account || DEFAULT_ACCOUNT } : { engine: "crew" as const, account: DEFAULT_ACCOUNT };

function WhoMayUse({ service, state, actions, host }: { service: Service; state: State; actions: Actions; host: string }) {
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const agents = state.agents.filter((a) => (a.host ?? "local") === host && !a.setup);
  const automations = state.automations[host] ?? [];
  if (!agents.length && !automations.length) return null;
  const allowed = (who: { id: string; engine: Engine; account?: string; mcp?: string[] | null }, save: (mcp: string[]) => Promise<{ error?: string }>) => {
    const account = accountOfRun(who.engine, who.account);
    const names = service.entries.filter((e) => accountKey(e.account) === accountKey(account)).map((e) => e.server.name);
    const picked = who.mcp ?? null;
    const toggle = async (on: boolean) => {
      const all = pickableConnectors(state.mcp[mcpKey(host, account.engine, account.account)]?.servers, picked);
      const now = picked ?? all.filter((n) => connectorOn(null, n));
      setSaving(who.id);
      setError(null);
      const r = await save(on ? [...now, ...names.filter((n) => !now.includes(n))] : now.filter((n) => !names.includes(n)));
      setSaving(null);
      if (r.error) setError(r.error);
    };
    return { on: names.some((n) => connectorOn(picked, n)), available: names.length > 0, toggle };
  };
  const rows = [
    ...agents.map((a) => ({
      id: a.id,
      name: a.name,
      kind: "Mate",
      icon: <AgentAvatar agent={a} size="sm" still />,
      ...allowed(a, (mcp) => actions.saveAgent({ id: a.id, mcp })),
    })),
    ...automations.map((a) => ({
      id: a.id,
      name: a.name,
      kind: "Automation",
      icon: <Icon d={CLOCK} size={15} />,
      ...allowed(a, (mcp) => actions.saveAutomation(host, { ...a, mcp })),
    })),
  ];
  return (
    <Group title="Who may use it" footer="Your own sessions always can.">
      {rows.map((row) => (
        <Row key={row.id} icon={row.icon} title={row.name} detail={row.available ? row.kind : `${row.kind}. Its account does not have ${service.name}`}>
          <Switch
            label={`${row.name} may use ${service.name}`}
            on={row.on}
            disabled={!row.available || saving === row.id}
            onChange={(on) => void row.toggle(on)}
          />
        </Row>
      ))}
      {error && (
        <p className="page-error" role="alert">
          {error}
        </p>
      )}
    </Group>
  );
}
