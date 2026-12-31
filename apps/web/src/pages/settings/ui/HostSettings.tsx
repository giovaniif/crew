import { useEffect, useRef } from "react";
import { ENGINE_NAME } from "@/entities/engine";
import { resourceText, setHostShown, size, useHiddenHosts } from "@/entities/host";
import { type Actions, hostName, type State } from "@/entities/yard";
import { explainHostError, HOST_STATE_LABEL, hostState, routeLabel } from "@/features/host-status";
import type { Host } from "@/shared/api";
import { pct } from "@/shared/lib";
import { HeaderMenu, MenuAction, Row, Switch } from "@/shared/ui";
import { InstallLog } from "./InstallLog";
import { PressureHistory } from "./PressureHistory";

const TOP = 3;

export function HostSettings({ state, actions }: { state: State; actions: Actions }) {
  const wanted = state.route.page === "hosts" ? state.route.host : undefined;
  return (
    <>
      {["local", ...state.hosts.map((h) => h.id)].map((id) => (
        <HostCard key={id} id={id} state={state} actions={actions} wanted={id === wanted} />
      ))}
      {state.hosts.length === 0 && <p className="page-note">Add a server or another computer to run sessions there too, over SSH or by its https address.</p>}
    </>
  );
}

function HostCard({ id, state, actions, wanted }: { id: string; state: State; actions: Actions; wanted: boolean }) {
  const card = useRef<HTMLElement>(null);
  const hidden = useHiddenHosts();
  useEffect(() => {
    if (wanted) card.current?.scrollIntoView({ block: "nearest" });
  }, [wanted]);
  const entry = state.hosts.find((h) => h.id === id);
  const name = hostName(state, id);
  const status = hostState(state, id);
  const host = status === "down" || status === "connecting" ? undefined : state.host[id];
  const install = state.installs[id];
  const problem = entry && status === "down" ? explainHostError(entry) : null;
  const where = entry ? [entry.destination || entry.url, routeLabel(entry)].filter(Boolean).join(" · ") : "This machine";
  const heading = `host-${id}`;
  return (
    <section ref={card} className="page-group" aria-labelledby={heading}>
      <div className="page-rows">
        <Row
          icon={<span className={`dot host-dot-${status}`} />}
          title={<h2 id={heading}>{name}</h2>}
          detail={where}
          below={host && host.memTotal > 0 ? <Meters host={host} /> : undefined}
        >
          <span className={`host-state host-state-${status}`}>{HOST_STATE_LABEL[status]}</span>
          {entry && (
            <HeaderMenu label={`More for ${name}`}>
              {(close) => (
                <>
                  {entry.kind === "ssh" && host && !install?.running && (
                    <MenuAction
                      title="Install the latest Crew there and restart it"
                      onPick={() => {
                        actions.installHost(id);
                        close();
                      }}
                    >
                      Update Crew
                    </MenuAction>
                  )}
                  <MenuAction
                    confirm="Click again to remove"
                    title="Its sessions keep running there"
                    onPick={() => {
                      actions.removeHost(id);
                      close();
                    }}
                  >
                    Remove host
                  </MenuAction>
                </>
              )}
            </HeaderMenu>
          )}
        </Row>
        {install && (install.running || !install.ok || status !== "ok") && <InstallLog install={install} machine={name} />}
        {problem && !install?.running && (
          <Row
            title={problem.title}
            detail={problem.hint}
            below={
              entry?.error && problem.title !== entry.error ? (
                <details>
                  <summary>Details</summary>
                  <code>{entry.error}</code>
                </details>
              ) : undefined
            }
          >
            {problem.install && entry?.kind === "ssh" && (
              <button type="button" className="btn-primary" onClick={() => actions.installHost(id)}>
                Install Crew
              </button>
            )}
          </Row>
        )}
        {host && status === "busy" && <Busiest state={state} actions={actions} host={host} />}
        {host && <PressureHistory state={state} actions={actions} id={id} host={host} />}
        <Row title="Show in the bottom bar" detail="Its status, and the usage of the accounts on it.">
          <Switch label={`Show ${name} in bottom bar`} on={!hidden.includes(id)} onChange={(on) => setHostShown(id, on)} />
        </Row>
      </div>
    </section>
  );
}

function Meters({ host }: { host: Host }) {
  const share = (used: number, total: number) => (total ? (used / total) * 100 : 0);
  const meters = [
    { label: "CPU", value: host.cpu, text: `${pct(host.cpu)} of ${host.cores} cores` },
    { label: "Memory", value: share(host.memUsed, host.memTotal), text: `${size(host.memUsed)} of ${size(host.memTotal)}` },
    { label: "Disk", value: share(host.diskUsed, host.diskTotal), text: `${size(host.diskUsed)} of ${size(host.diskTotal)}` },
  ];
  return (
    <div className="host-meters">
      {meters.map(({ label, value, text }) => (
        <div key={label} className={`host-meter ${value >= 90 ? "level-warn" : ""}`}>
          <span className="host-meter-name">{label}</span>
          <div className="bar-track" role="progressbar" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
            <div className="bar-fill" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
          </div>
          <span className="muted small">{text}</span>
        </div>
      ))}
    </div>
  );
}

function Busiest({ state, actions, host }: { state: State; actions: Actions; host: Host }) {
  const top = (host.episode?.top.sessions ?? []).filter((usage) => state.sessions[usage.id]).slice(0, TOP);
  return (
    <>
      <Row
        title={host.pressure || "Under pressure"}
        detail={host.queued?.length ? `${host.queued.length} waiting to start until it eases` : "New sessions wait until it eases"}
      />
      {top.map((usage) => {
        const session = state.sessions[usage.id];
        return (
          <Row
            key={usage.id}
            title={session.title}
            detail={`${ENGINE_NAME[session.engine]} · ${resourceText(usage)}`}
            onOpen={() => actions.go({ page: "session", id: usage.id })}
          >
            {session.status === "running" && (
              <button type="button" className="btn" aria-label={`Stop ${session.title}`} onClick={() => actions.interrupt(usage.id)}>
                Stop
              </button>
            )}
          </Row>
        );
      })}
    </>
  );
}
