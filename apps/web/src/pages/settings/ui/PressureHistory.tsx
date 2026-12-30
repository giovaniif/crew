import { useState } from "react";
import { ENGINE_NAME } from "@/entities/engine";
import { episodeLength, episodePeaks, episodeStart, mergePages, resourceText } from "@/entities/host";
import type { Actions, State } from "@/entities/yard";
import type { Host, PressureEpisode } from "@/shared/api";
import { Row } from "@/shared/ui";

const gbLimit = (bytes: number) => String(Number((bytes / 1024 ** 3).toFixed(1)));

export function queuePolicy(host: Host): string {
  const limits = host.limits;
  if (!limits) return "";
  if (limits.forced) return "New sessions wait: pressure is forced on (YARD_FORCE_PRESSURE=1).";
  const cpu = limits.cpuBusyPercent == null ? `load is above ${host.cores}` : `CPU is ${limits.cpuBusyPercent}% busy`;
  return `New sessions wait while ${cpu}${limits.minFreeBytes > 0 ? ` or under ${gbLimit(limits.minFreeBytes)} GB of memory is free` : ""}.`;
}

export function PressureHistory({ state, actions, id, host }: { state: State; actions: Actions; id: string; host: Host }) {
  const [open, setOpen] = useState(false);
  const older = state.pressureOlder[id];
  const closed = mergePages(host.episodes ?? [], older?.episodes ?? []);
  const all = host.episode ? [host.episode, ...closed] : closed;
  const more = older ? older.more : (host.episodes?.length ?? 0) >= 5;
  return (
    <Row
      title="Overloads"
      detail={queuePolicy(host)}
      below={
        open && all.length > 0 ? (
          <>
            <ol className="pressure-list" aria-label="Overloads, newest first">
              {all.map((ep) => (
                <Episode key={ep.id} state={state} actions={actions} ep={ep} />
              ))}
            </ol>
            {more && closed.length > 0 && (
              <button type="button" className="btn-text" disabled={older?.loading} onClick={() => actions.loadPressure(id, closed[closed.length - 1].start)}>
                {older?.loading ? "Loading…" : "Show older"}
              </button>
            )}
          </>
        ) : undefined
      }
    >
      {all.length === 0 ? (
        <span className="muted small">None in 7 days</span>
      ) : (
        <button type="button" className="btn" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Hide" : `Show ${all.length}${more ? "+" : ""}`}
        </button>
      )}
    </Row>
  );
}

function Episode({ state, actions, ep }: { state: State; actions: Actions; ep: PressureEpisode }) {
  return (
    <li className="pressure-episode">
      <div className="pressure-episode-head">
        <strong>{episodeStart(ep)}</strong>
        <span className={ep.end == null ? "small pressure-now" : "muted small"}>
          {ep.end == null ? `Now · ${episodeLength(ep, ep.lastSeen)}` : episodeLength(ep, ep.lastSeen)}
        </span>
      </div>
      <div className="muted small">{episodePeaks(ep)}</div>
      {(ep.top.sessions.length > 0 || ep.top.procs.length > 0) && (
        <ul className="pressure-tops" aria-label="Top use at the peak">
          {ep.top.sessions.map((s) => (
            <li key={s.id}>
              {state.sessions[s.id] ? (
                <button type="button" className="btn-text note-link pressure-session" onClick={() => actions.go({ page: "session", id: s.id })}>
                  {s.title}
                </button>
              ) : (
                <span>{s.title}</span>
              )}
              <span className="muted small">
                {ENGINE_NAME[s.engine] ?? s.engine}
                {s.automation ? ` · ${s.automation}` : ""} · {resourceText(s)}
              </span>
            </li>
          ))}
          {ep.top.procs.map((p) => (
            <li key={p.pid}>
              <code title={p.cmd}>{p.cmd}</code>
              <span className="muted small">
                not a session · pid {p.pid} · {resourceText(p)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
