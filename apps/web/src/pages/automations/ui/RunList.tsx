import { useRef, useState } from "react";
import { type CardStatus, RUN_LABEL, type RunOutcome, runLabel, runOutcome, runTook } from "@/entities/automation";
import { type Actions, hostName, hostOnline, type State } from "@/entities/yard";
import { SessionLinkMenu } from "@/features/session-links";
import { hostOf, type SessionMeta } from "@/shared/api";
import { duration } from "@/shared/lib";
import { AnchoredPopover, Group, Icon, MORE, PIN } from "@/shared/ui";

const FIRST = 5;

export function Mark({ kind }: { kind: RunOutcome | string }) {
  return (
    <span className={`mark mark-${kind}`} aria-hidden="true">
      {kind === "approval" && <span className="mark-bang">!</span>}
    </span>
  );
}

export function RunList({
  name,
  runs,
  status,
  state,
  actions,
  now,
}: {
  name: string;
  runs: SessionMeta[];
  status: CardStatus;
  state: State;
  actions: Actions;
  now: number;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? runs : runs.slice(0, FIRST);
  return (
    <Group
      title="Runs"
      action={
        runs.length > FIRST && (
          <button type="button" className="btn-text" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? "Show fewer" : `Show all ${runs.length}`}
          </button>
        )
      }
    >
      {!status.runId && <p className={`page-row muted status-${status.tone}`}>{status.tone === "quiet" ? "No runs yet." : status.title}</p>}
      {shown.map((run) => (
        <RunRow key={run.id} run={run} name={name} state={state} actions={actions} now={now} />
      ))}
    </Group>
  );
}

function RunRow({ run, name, state, actions, now }: { run: SessionMeta; name: string; state: State; actions: Actions; now: number }) {
  const outcome = runOutcome(run);
  const when = runLabel(run, name, now);
  const online = hostOnline(state, hostOf(run));
  const more = useRef<HTMLButtonElement>(null);
  const [links, setLinks] = useState(false);
  const close = () => setLinks(false);
  return (
    <div
      className="page-row page-row-open automation-run"
      onContextMenu={(event) => {
        event.preventDefault();
        setLinks(true);
      }}
    >
      <div className="page-row-line">
        <span className="page-row-icon">
          <Mark kind={outcome} />
        </span>
        <span className="page-row-text">
          <button type="button" className="btn-text page-row-title" title={run.title} onClick={() => actions.go({ page: "session", id: run.id })}>
            {when}
          </button>
        </span>
        <span className="page-row-side">
          <span className={`small muted run-${outcome}`}>{RUN_LABEL[outcome]}</span>
          <span className="muted small automation-run-time">{duration(runTook(run, now))}</span>
          <button
            type="button"
            className="btn-icon"
            aria-label={run.pinned ? `Run ${when} is pinned` : `Pin run ${when}`}
            title={run.pinned ? "Pinned: it is in the sidebar" : "Pin: bring it back to the sidebar"}
            disabled={!!run.pinned || !online}
            onClick={() => actions.setPinned(run.id, true)}
          >
            <Icon d={PIN} size={13} />
          </button>
          <button
            type="button"
            ref={more}
            className="btn-icon"
            aria-label={`Linked sessions for run ${when}`}
            title="Linked sessions"
            aria-haspopup="dialog"
            aria-expanded={links}
            onClick={() => setLinks(!links)}
          >
            <Icon d={MORE} size={15} />
          </button>
        </span>
      </div>
      {links && (
        <AnchoredPopover anchor={more} label="Linked sessions" variant="run-links-menu" onClose={close}>
          <div role="menu" aria-label="Linked sessions">
            <SessionLinkMenu session={run} sessions={state.sessions} actions={actions} online={online} close={close} hostName={(id) => hostName(state, id)} />
          </div>
        </AnchoredPopover>
      )}
    </div>
  );
}
