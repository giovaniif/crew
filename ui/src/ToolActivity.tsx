// Reusable Cloudflare-inspired tool-calling and turn-activity components,
// shared across coding sessions, named mate conversations, and workspace
// subagent cards on both desktop and mobile viewports.
import { useState, type ReactNode } from "react";
import type { Item, ToolItem } from "./protocol";
import {
  didNotRun,
  duration,
  liveStatus,
  stepCategory,
  stepCommand,
  stepCountLabel,
  summarize,
  summaryNamesSteps,
  thoughtLine,
  toolLabel,
  type ActivityItem,
  type Row,
  type WorkItem,
} from "./thread";
import { CopyButton } from "./CopyButton";
import { EngineIcon } from "./EngineIcon";
import { AgentAvatar } from "./AgentsPage";
import { CHEVRON_RIGHT, CopyBlock, Icon, Markdown } from "./App";
import { CHECK_PATH, CHEVRON_DOWN, CROSS_PATH, Disclosure, Elapsed, StepIcon, actorStyle, type ActivityActor } from "./activityPrimitives";
import { readToolUiMode } from "./tanstack/mode";
import { TanStackActivityRow, TanStackLiveActivity } from "./tanstack/TanStackToolActivity";

export { Disclosure, Elapsed, StepIcon, type ActivityActor } from "./activityPrimitives";

/** Animated actor mark beside the live shimmering status ticker (like
 *  Cloudflare's floating cloud): the mate's 3D face or the session's engine. */
function ActorMark({ actor, waiting }: { actor?: ActivityActor; waiting: boolean }) {
  if (actor?.kind === "agent") {
    return (
      <span className={`activity-actor${waiting ? " is-waiting" : ""}`} aria-hidden="true">
        <AgentAvatar agent={actor.agent} size="xs" busy={!waiting} still={waiting} />
      </span>
    );
  }
  if (actor?.kind === "engine") {
    return (
      <span className={`activity-actor activity-actor-engine${waiting ? " is-waiting" : ""}`} aria-hidden="true">
        <EngineIcon engine={actor.engine} size={14} />
      </span>
    );
  }
  return <span className={`activity-actor-dot${waiting ? " is-waiting" : ""}`} aria-hidden="true" />;
}

/** Unified Cloudflare-style live activity block shown while a turn runs:
 *  - Header: "Working · 2 steps · 4s ⌄" (clickable when steps exist)
 *  - Below it while collapsed: animated actor mark + warm shimmering status line
 *  - Clicking smoothly expands the live step timeline card. */
export function LiveActivity(props: {
  entries: ActivityItem[];
  since: number | null;
  actor?: ActivityActor;
  render?(item: Item): ReactNode;
  label?: string;
  /** Overrides the default ticker text when `entries` is empty (e.g. background subagents). */
  sublabel?: string;
  /** Keep approval-waiting tool rows directly visible in coding sessions. */
  showWaitingRows?: boolean;
}) {
  if (readToolUiMode() === "tanstack") {
    return <TanStackLiveActivity {...props} />;
  }
  return <CloudflareLiveActivity {...props} />;
}

function CloudflareLiveActivity({
  entries,
  since,
  actor,
  render,
  label = "Working",
  sublabel,
  showWaitingRows = true,
}: {
  entries: ActivityItem[];
  since: number | null;
  actor?: ActivityActor;
  render?(item: Item): ReactNode;
  label?: string;
  sublabel?: string;
  showWaitingRows?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const count = entries.length;
  const status = !count && sublabel ? { key: `sub-${sublabel}`, label: sublabel, category: "subagent" as const, waiting: false } : liveStatus(entries);
  const stepText = stepCountLabel(count);
  const expandable = count > 0;
  const waitingSteps = showWaitingRows ? entries.filter((e): e is ToolItem => e.kind === "tool" && e.asked === "waiting") : [];

  return (
    <div className="working activity-live" role="status" style={actorStyle(actor)}>
      {expandable ? (
        <button type="button" className="fold-row activity-head" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="activity-head-label">{label}</span>
          {stepText && <span className="activity-sep" aria-hidden="true">·</span>}
          {stepText && <span className="activity-count">{stepText}</span>}
          {since != null && (
            <>
              <span className="activity-sep" aria-hidden="true">·</span>
              <span className="activity-elapsed">
                <Elapsed since={since} />
              </span>
            </>
          )}
          <span className={`activity-chevron${open ? " open" : ""}`} aria-hidden="true">
            <Icon d={CHEVRON_DOWN} size={13} />
          </span>
        </button>
      ) : (
        <div className="fold-row fold-row-static activity-head">
          <span className="activity-head-label">{label}</span>
          {since != null && (
            <>
              <span className="activity-sep" aria-hidden="true">·</span>
              <span className="activity-elapsed">
                <Elapsed since={since} />
              </span>
            </>
          )}
        </div>
      )}

      {!open && (
        <div className="activity-ticker-row">
          <ActorMark actor={actor} waiting={status.waiting} />
          <span key={status.key} className="activity-ticker">
            <span className={status.waiting ? "activity-ticker-text warn" : "activity-ticker-text shimmer-warm"}>{status.label}</span>
            {status.detail && <code className="activity-ticker-detail">{status.detail}</code>}
          </span>
        </div>
      )}

      {!open && waitingSteps.length > 0 && (
        <div className="activity-waiting">
          {waitingSteps.map((e) => (
            <StepRow key={e.key} entry={e} />
          ))}
        </div>
      )}

      {expandable && (
        <Disclosure open={open}>
          <StepTimeline entries={entries} render={render} />
        </Disclosure>
      )}
    </div>
  );
}

/** Framed vertical step timeline used inside expanded folds, work groups,
 *  mate activity drawers, and live activity panels. */
export function StepTimeline({ entries, render }: { entries: ActivityItem[]; render?(item: Item): ReactNode }) {
  return (
    <div className="step-timeline">
      {entries.map((entry) =>
        entry.kind === "diff" ? (
          <div key={entry.key} className="step-diff">
            {render?.(entry)}
          </div>
        ) : (
          <StepRow key={entry.key} entry={entry} />
        ),
      )}
    </div>
  );
}

/** One work step: a thought, a tool call, or a nested subagent. */
export function StepRow({ entry }: { entry: WorkItem }) {
  if (readToolUiMode() === "tanstack") {
    return <TanStackLiveActivity entries={entries} since={since} actor={actor} render={render} label={label} sublabel={sublabel} />;
  }
  const [open, setOpen] = useState(false);

  if (entry.kind === "reasoning") {
    const line = thoughtLine(entry.text);
    const state = entry.streaming ? "running" : "ok";
    return (
      <div className="tool step-item">
        <button type="button" className="btn-quiet tool-row step-row" aria-expanded={open} onClick={() => setOpen(!open)}>
          <StepIcon category="thought" state={state} />
          <span className={`tool-label${entry.streaming ? " shimmer-warm" : ""}`}>{entry.streaming ? "Thinking" : "Thought"}</span>
          {line && <span className="thought-line">{line}</span>}
          <span className={`tool-chevron step-chevron${open ? " open" : ""}`} aria-hidden="true">
            <Icon d={CHEVRON_RIGHT} size={12} />
          </span>
        </button>
        <Disclosure open={open}>
          <div className="thought">
            <Markdown text={entry.text} />
          </div>
        </Disclosure>
      </div>
    );
  }

  if (entry.agent || entry.steps?.length) return <SubagentRow entry={entry} />;

  const expandable = entry.input != null || !!entry.output;
  const command = stepCommand(entry);
  const skipped = didNotRun(entry);
  const waiting = entry.asked === "waiting";
  const visualState = waiting ? "waiting" : skipped ? "skipped" : entry.state === "running" ? "running" : entry.state === "failed" ? "failed" : "ok";
  const label = toolLabel(entry);

  return (
    <div className="tool step-item">
      <div className="tool-line">
        <button type="button" className="btn-quiet tool-row step-row" aria-expanded={open} disabled={!expandable} onClick={() => setOpen(!open)}>
          <StepIcon category={stepCategory(entry)} state={visualState} />
          <span className={`tool-label${visualState === "running" ? " shimmer-warm" : ""}`}>{label}</span>
          {entry.detail && <code className="step-detail">{entry.detail}</code>}
          {visualState === "running" && <span className="step-spinner" aria-label="running" />}
          {waiting && label === entry.title && <span className="muted step-state warn">· waiting</span>}
          {skipped ? (
            <span className="muted step-state">· {entry.asked === "denied" ? "denied" : "not answered"}</span>
          ) : entry.state === "failed" ? (
            <span className="bad step-state">
              <Icon d={CROSS_PATH} size={11} />
              failed
            </span>
          ) : (
            visualState === "ok" && (
              <span className="step-check" aria-hidden="true">
                <Icon d={CHECK_PATH} size={11} />
              </span>
            )
          )}
          {expandable && (
            <span className={`tool-chevron step-chevron${open ? " open" : ""}`} aria-hidden="true">
              <Icon d={CHEVRON_RIGHT} size={12} />
            </span>
          )}
        </button>
        {command && <CopyButton text={command} label="Copy command" />}
      </div>
      {expandable && (
        <Disclosure open={open}>
          <div className="step-details">
            {entry.input != null && <CopyBlock text={JSON.stringify(entry.input, null, 2)} className="tool-output" label="Copy input" />}
            {entry.output && <CopyBlock text={entry.output} className="tool-output" label="Copy output" />}
          </div>
        </Disclosure>
      )}
    </div>
  );
}

/** A subagent call: one line in the thread or a structured card in the
 *  Workspace Subagents tab. Opens smoothly to its nested steps and report. */
export function SubagentRow({ entry, card = false }: { entry: ToolItem; card?: boolean }) {
  if (readToolUiMode() === "tanstack") {
    return <TanStackLiveActivity entries={entries} since={since} actor={actor} render={render} label={label} sublabel={sublabel} />;
  }
  const [open, setOpen] = useState(false);
  const steps = entry.steps ?? [];
  const expandable = steps.length > 0 || !!entry.output;
  const latest = steps[steps.length - 1];
  const parts = [
    entry.state === "running" ? "running" : entry.state === "failed" ? "failed" : "done",
    entry.state !== "running" && entry.ms != null ? duration(entry.ms) : null,
    steps.length ? stepCountLabel(steps.length) : null,
  ].filter(Boolean);
  const visualState = entry.state === "running" ? "running" : entry.state === "failed" ? "failed" : "ok";
  const chevron = (
    <span className={`tool-chevron${open ? " open" : ""}${expandable ? "" : " hidden"}`} aria-hidden="true">
      <Icon d={CHEVRON_RIGHT} size={12} />
    </span>
  );
  const status = (
    <>
      {entry.state === "running" && <span className="step-spinner" aria-label="running" />}
      <span className={entry.state === "failed" ? "bad small" : "muted small"}>{parts.join(" · ")}</span>
    </>
  );
  const latestLine = entry.state === "running" && latest && !open ? <code className={card ? undefined : "subagent-inline-latest"}>{latest.detail}</code> : null;

  return (
    <div className={`tool agent ${card ? "subagent" : "step-item"}`}>
      {card ? (
        // The pane lists only subagents, so the task leads and the word "Mate"
        // goes; type, state and the latest step line up under it in every card.
        <button type="button" className="btn-quiet tool-row subagent-head" aria-expanded={open} disabled={!expandable} onClick={() => setOpen(!open)}>
          {chevron}
          <span className="subagent-title">{entry.detail || "Agent"}</span>
          <span className="subagent-meta">
            {entry.agent && <span className="agent-type">{entry.agent}</span>}
            {status}
          </span>
          {latestLine && <span className="subagent-latest">{latestLine}</span>}
        </button>
      ) : (
        <button type="button" className="btn-quiet tool-row step-row" aria-expanded={open} disabled={!expandable} onClick={() => setOpen(!open)}>
          <StepIcon category="subagent" state={visualState} />
          <span className={`tool-label${entry.state === "running" ? " shimmer-warm" : ""}`}>Mate</span>
          {entry.detail && <span className="agent-what">{entry.detail}</span>}
          {entry.agent && <span className="agent-type">{entry.agent}</span>}
          {status}
          {latestLine}
          {expandable && (
            <span className={`tool-chevron step-chevron${open ? " open" : ""}`} aria-hidden="true">
              <Icon d={CHEVRON_RIGHT} size={12} />
            </span>
          )}
        </button>
      )}
      {expandable && (
        <Disclosure open={open}>
          <div className="agent-body">
            {steps.length > 0 && <StepTimeline entries={steps} />}
            {entry.output && <CopyBlock text={entry.output} className="tool-output" label="Copy output" />}
          </div>
        </Disclosure>
      )}
    </div>
  );
}

/** Mate conversation activity: live Cloudflare-style shimmer while running,
 *  and a smooth collapsible "Activity · N steps · 7s ⌄" drawer once settled. */
export function MateActivity({
  row,
  render,
  working = false,
  since = null,
  actor,
}: {
  row: Extract<Row, { type: "activity" }>;
  render(item: Item): ReactNode;
  working?: boolean;
  since?: number | null;
  actor?: ActivityActor;
}) {
  if (readToolUiMode() === "tanstack") {
    return <TanStackLiveActivity entries={entries} since={since} actor={actor} render={render} label={label} sublabel={sublabel} />;
  }
  const [open, setOpen] = useState(false);

  if (row.live && working) {
    return <LiveActivity entries={row.entries} since={since} actor={actor} render={render} showWaitingRows={false} />;
  }

  const count = stepCountLabel(row.entries.length);
  return (
    <div className="work mate-activity" style={actorStyle(actor)}>
      <button type="button" className="fold-row work-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="activity-head-label">Activity</span>
        {count && <span className="activity-sep" aria-hidden="true">·</span>}
        {count && <span className="activity-count">{count}</span>}
        {row.ms != null && (
          <>
            <span className="activity-sep" aria-hidden="true">·</span>
            <span className="activity-elapsed">{duration(row.ms)}</span>
          </>
        )}
        {row.failed && <span className="bad step-state">· Failed step</span>}
        <span className={`activity-chevron${open ? " open" : ""}`} aria-hidden="true">
          <Icon d={CHEVRON_DOWN} size={13} />
        </span>
      </button>
      <Disclosure open={open}>
        <StepTimeline entries={row.entries} render={render} />
      </Disclosure>
    </div>
  );
}

/** Consecutive tool calls and thoughts between messages.
 *  When `live && working` it renders the unified Cloudflare-style LiveActivity;
 *  when waiting for approval it keeps the waiting step visible; once done it
 *  folds cleanly into one summary disclosure. */
export function WorkGroup({
  entries,
  live,
  working = false,
  since = null,
  actor,
}: {
  entries: WorkItem[];
  live: boolean;
  working?: boolean;
  since?: number | null;
  actor?: ActivityActor;
}) {
  if (readToolUiMode() === "tanstack") {
    return <TanStackLiveActivity entries={entries} since={since} actor={actor} render={render} label={label} sublabel={sublabel} />;
  }
  const [open, setOpen] = useState(false);

  if (live && working) {
    return <LiveActivity entries={entries} since={since} actor={actor} />;
  }

  if (entries.length === 1) return <StepRow entry={entries[0]} />;

  if (live && !open) {
    return (
      <div className="work">
        <button type="button" className="fold-row work-more" aria-expanded={false} onClick={() => setOpen(true)}>
          <span>{entries.length - 1} earlier {entries.length === 2 ? "step" : "steps"}</span>
          <span className="activity-chevron" aria-hidden="true">
            <Icon d={CHEVRON_DOWN} size={12} />
          </span>
        </button>
        <StepRow entry={entries[entries.length - 1]} />
      </div>
    );
  }

  const summary = summarize(entries) || "Worked";
  const count = !summaryNamesSteps(summary) ? stepCountLabel(entries.length) : "";

  return (
    <div className="work">
      <button type="button" className="fold-row work-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{summary}</span>
        {count && <span className="activity-sep" aria-hidden="true">·</span>}
        {count && <span className="activity-count">{count}</span>}
        <span className={`activity-chevron${open ? " open" : ""}`} aria-hidden="true">
          <Icon d={CHEVRON_DOWN} size={13} />
        </span>
      </button>
      <Disclosure open={open}>
        <StepTimeline entries={entries} />
      </Disclosure>
    </div>
  );
}

/** A finished turn's work, folded above its answer ("Worked for 7s · 2 steps ⌄").
 *  Opening reveals the step timeline directly in one click. */
export function TurnFold({
  row,
  render,
  actor,
}: {
  row: Extract<Row, { type: "fold" }>;
  render(item: Item): ReactNode;
  actor?: ActivityActor;
}) {
  if (readToolUiMode() === "tanstack") {
    return <TanStackLiveActivity entries={entries} since={since} actor={actor} render={render} label={label} sublabel={sublabel} />;
  }
  const [open, setOpen] = useState(false);
  const verb = row.status === "interrupted" ? "Stopped after" : "Worked for";
  const label = row.ms != null ? `${verb} ${duration(row.ms)}` : row.status === "interrupted" ? "Stopped" : "Worked";
  const count = row.steps > 0 && !summaryNamesSteps(row.summary) ? stepCountLabel(row.steps) : "";

  // Its messages and steps follow in place: this line only says how long.
  if (row.inline) {
    return (
      <div className="fold" style={actorStyle(actor)}>
        <div className="fold-row fold-row-static">
          <span className="activity-head-label">{label}</span>
          {count && <span className="activity-sep" aria-hidden="true">·</span>}
          {count && <span className="activity-count">{count}</span>}
          {row.summary && <span className="muted">· {row.summary}</span>}
        </div>
      </div>
    );
  }

  return (
    <div className="fold" style={actorStyle(actor)}>
      <button type="button" className="fold-row" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="activity-head-label">{label}</span>
        {count && <span className="activity-sep" aria-hidden="true">·</span>}
        {count && <span className="activity-count">{count}</span>}
        {row.summary && <span className="muted fold-summary">· {row.summary}</span>}
        <span className={`activity-chevron${open ? " open" : ""}`} aria-hidden="true">
          <Icon d={CHEVRON_DOWN} size={13} />
        </span>
      </button>
      <Disclosure open={open}>
        <div className="fold-body">
          {row.rows.map((r) =>
            // Inside an already-opened turn fold, render work groups directly as
            // a timeline so one click reveals every step without a nested toggle.
            r.type === "work" ? (
              <StepTimeline key={r.key} entries={r.entries} />
            ) : (
              <ActivityRow key={r.key} row={r} render={render} actor={actor} />
            ),
          )}
        </div>
      </Disclosure>
    </div>
  );
}

/** Dispatches any thread Row (item, activity, work group, widget, stopped mark, or turn fold). */
export function ActivityRow({
  row,
  render,
  widget,
  working = false,
  since = null,
  actor,
}: {
  row: Row;
  render(item: Item): ReactNode;
  widget?(tool: ToolItem): ReactNode;
  working?: boolean;
  since?: number | null;
  actor?: ActivityActor;
}) {
  if (readToolUiMode() === "tanstack") {
    return <TanStackActivityRow row={row} render={render} widget={widget} working={working} since={since} actor={actor} />;
  }
  if (row.type === "item") return <>{render(row.item)}</>;
  if (row.type === "artifacts") return null;
  if (row.type === "activity") return <MateActivity row={row} render={render} working={working && !!row.live} since={since} actor={actor} />;
  if (row.type === "work") return <WorkGroup entries={row.entries} live={row.live} working={working && row.live} since={since} actor={actor} />;
  if (row.type === "widget") return <>{widget?.(row.tool) ?? null}</>;
  if (row.type === "stopped") return <div className="stopped-mark muted">{row.ms != null ? `Stopped after ${duration(row.ms)}` : "Stopped"}</div>;
  return <TurnFold row={row} render={render} actor={actor} />;
}
