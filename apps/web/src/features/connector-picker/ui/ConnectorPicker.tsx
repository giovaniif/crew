import { useEffect, useState } from "react";
import { connectorOn, displayName, knownFor, pickableConnectors, ServiceTile, shortError, toggleConnector } from "@/entities/connector";
import { type Actions, hostOnline, mcpKey, type State } from "@/entities/yard";
import type { ConnectorEngine, Engine } from "@/shared/api";
import { Group, Row, Switch } from "@/shared/ui";

const OWN_ENGINES: Engine[] = ["claude", "codex"];
const FILTER_FROM = 8;

export function ConnectorPicker({
  state,
  actions,
  host,
  engine,
  account,
  value,
  onChange,
  who,
}: {
  state: State;
  actions: Actions;
  host: string;
  engine: Engine;
  account: string;
  value: string[] | null;
  onChange(list: string[]): void;
  who: string;
}) {
  const own = OWN_ENGINES.includes(engine);
  const listEngine: ConnectorEngine = own ? engine : "crew";
  const listAccount = own ? account : "default";
  const status = state.mcp[mcpKey(host, listEngine, listAccount)];
  const online = hostOnline(state, host);
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (online && !status) actions.mcpStatus(host, listEngine, listAccount);
  }, [online, host, listEngine, listAccount, !!status]);

  const names = pickableConnectors(status?.servers, value);
  const rows = names.map((name) => {
    const server = status?.servers?.find((s) => s.name === name);
    return {
      id: name,
      on: connectorOn(value, name),
      brand: server && knownFor(server)?.brand,
      ...(server ? displayName(server) : { name, via: "No longer listed" }),
    };
  });
  const on = rows.filter((row) => row.on).length;
  const words = query.trim().toLowerCase();
  const shown = rows.filter((row) => `${row.name} ${row.via} ${row.id}`.toLowerCase().includes(words));
  const note = names.length
    ? ""
    : status?.error
      ? shortError(status.error)
      : !status && !online
        ? "This host is offline, so its connectors can't be listed."
        : status?.servers
          ? "This account has no connectors yet."
          : "Loading connectors…";
  return (
    <Group
      title={
        <>
          Connectors
          {names.length > 0 && (
            <span className="page-count">
              {on} of {names.length} on
            </span>
          )}
        </>
      }
      action={
        <button type="button" className="btn-text" onClick={() => actions.go({ page: "connectors" })}>
          Manage
        </button>
      }
      footer={value === null && names.length > 0 ? `${who} gets every connector but Metabase until you change one here.` : undefined}
    >
      {names.length > FILTER_FROM && (
        <input className="field" type="search" aria-label="Filter connectors" placeholder="Filter" value={query} onChange={(e) => setQuery(e.target.value)} />
      )}
      {note && <p className="page-row muted">{note}</p>}
      {shown.map((row) => (
        <Row key={row.id} icon={<ServiceTile service={row} size="sm" />} title={row.name} detail={row.via}>
          <Switch label={`${who} may use ${row.name}`} on={row.on} onChange={() => onChange(toggleConnector(value, names, row.id))} />
        </Row>
      ))}
      {names.length > 0 && !shown.length && <p className="page-row muted">No connector matches “{query}”.</p>}
    </Group>
  );
}
