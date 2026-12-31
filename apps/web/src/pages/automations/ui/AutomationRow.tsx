import { useMemo, useState } from "react";
import { type CardStatus, cardStatus, runOutcome, runSummary, runsOf, scheduleLine, stripRuns } from "@/entities/automation";
import { type Actions, hostOnline, type State } from "@/entities/yard";
import type { Automation } from "@/shared/api";
import { Icon, PLAY, Row, Switch } from "@/shared/ui";
import { Mark } from "./RunList";

const STRIP = 6;
const STATUS_MARK: Record<CardStatus["tone"], string> = { live: "working", approval: "approval", ok: "done", bad: "failed", warn: "skipped", quiet: "idle" };

export function AutomationRow({ state, actions, host, a, now }: { state: State; actions: Actions; host: string; a: Automation; now: number }) {
  const online = hostOnline(state, host);
  const runs = useMemo(() => runsOf(state.sessions, host, a.id), [state.sessions, host, a.id]);
  const [starting, setStarting] = useState(false);
  const [message, setMessage] = useState("");
  const status = cardStatus(a, runs, now);
  const speaks = status.tone !== "ok" && (status.tone !== "quiet" || !!status.runId);
  const enable = async (enabled: boolean) => {
    setMessage("");
    const r = await actions.saveAutomation(host, { id: a.id, enabled });
    if (r.error) setMessage(r.error);
  };
  const run = async () => {
    setStarting(true);
    setMessage("");
    const r = await actions.runAutomation(host, a.id);
    setStarting(false);
    if (r.error) setMessage(r.error);
  };
  return (
    <Row
      label={a.name}
      className={a.enabled ? "" : "automation-off"}
      icon={
        <span title={status.title}>
          <Mark kind={STATUS_MARK[status.tone]} />
        </span>
      }
      title={a.name}
      detail={
        <>
          {scheduleLine(a, now)}
          {speaks && (
            <>
              {" · "}
              <span className={`status-${status.tone}`} title={status.title}>
                {status.text}
              </span>
            </>
          )}
        </>
      }
      below={
        message && (
          <p className="page-error" role="status">
            {message}
          </p>
        )
      }
      onOpen={() => actions.go({ page: "automation", host, id: a.id })}
    >
      {runs.length > 1 && (
        <div className="automation-strip" role="group" aria-label={`Recent runs of ${a.name}, newest last`}>
          {stripRuns(runs, STRIP).map((r) => {
            const summary = runSummary(r, now, a.name);
            return (
              <button
                type="button"
                key={r.id}
                className="btn-icon run-mark"
                aria-label={`Open run ${summary}`}
                title={summary}
                onClick={() => actions.go({ page: "session", id: r.id })}
              >
                <Mark kind={runOutcome(r)} />
              </button>
            );
          })}
        </div>
      )}
      <button
        type="button"
        className="btn-icon"
        aria-label={`Run now: ${a.name}`}
        title={starting ? "Starting" : "Run now"}
        disabled={!online || starting}
        onClick={() => void run()}
      >
        <Icon d={PLAY} size={14} />
      </button>
      <Switch
        label={`Enabled: ${a.name}`}
        on={a.enabled}
        title={a.enabled ? "On: runs on its schedule" : "Off: runs only when you start it"}
        disabled={!online}
        onChange={(enabled) => void enable(enabled)}
      />
    </Row>
  );
}
