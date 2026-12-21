// Reusable Cloudflare-inspired tool-calling and turn-activity components,
// shared across coding sessions, named mate conversations, and workspace
// subagent cards on both desktop and mobile viewports.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Agent, Engine, Item, ToolItem } from "./protocol";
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
  type StepCategory,
  type WorkItem,
} from "./thread";
import { CopyButton } from "./CopyButton";
import { EngineIcon } from "./EngineIcon";
import { AgentAvatar } from "./AgentsPage";
import { CHEVRON_RIGHT, CopyBlock, Icon, Markdown } from "./App";

const CHEVRON_DOWN = "M6 9l6 6 6-6";
const CHECK = "M5 13l4 4L19 7";
const CROSS = "M18 6 6 18M6 6l12 12";
const STEP_PATHS: Record<StepCategory, string> = {
  command: "M4 17l6-5-6-5M12 19h8",
  read: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8ZM14 3v5h5",
  edit: "M4 20h4L19 9l-4-4L4 16ZM13.5 6.5l4 4",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM21 21l-4.35-4.35",
  board: "M3 5h8v6H3ZM13 5h8v4h-8ZM13 11h8v8h-8ZM3 13h8v6H3Z",
  context: "M12 2L2 7l10 5 10-5-10-5ZM2 17l10 5 10-5M2 12l10 5 10-5",
  subagent: "M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM18 9a9 9 0 0 1-9 9",
  thought: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z",
  other: "M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z",
};

/** Who is doing the work: a named Mate (animated 3D face + its bubble accent)
 *  or a coding session's Engine (engine mark + brand accent). */
export type ActivityActor =
  | { kind: "agent"; agent: Agent }
  | { kind: "engine"; engine: Engine };

/** Accent CSS token for the warm shimmer sweep and live glyph. Uses only tokens
 *  defined in :root or on .mate-thread so every surface stays on the design system. */
function actorStyle(actor?: ActivityActor): CSSProperties | undefined {
  if (!actor) return undefined;
  if (actor.kind === "agent") {
    return { "--activity-accent": "var(--mate-bubble-fill, var(--ink))" } as CSSProperties;
  }
  if (actor.engine === "claude") return { "--activity-accent": "var(--brand-claude)" } as CSSProperties;
  if (actor.engine === "gemini") return { "--activity-accent": "var(--brand-gemini)" } as CSSProperties;
  return undefined;
}

/** Seconds since `since` (ms), ticking via direct DOM write so a long thread
 *  never re-renders every second. */
export function Elapsed({ since }: { since: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const tick = () => {
      if (ref.current) ref.current.textContent = duration(Date.now() - since);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [since]);
  return <span ref={ref} />;
}

/** Smooth height + opacity collapsible container (CSS grid-rows 0fr -> 1fr).
 *  Mounts children on open and unmounts them once the close transition finishes
 *  so collapsed tool rows and diffs never clutter the DOM or break count checks. */
export function Disclosure({ open, className = "", children }: { open: boolean; className?: string; children: ReactNode }) {
  const [closing, setClosing] = useState(false);
  const [shown, setShown] = useState(open);
  const prevOpen = useRef(open);

  if (prevOpen.current && !open && !closing) {
    setClosing(true);
  }
  prevOpen.current = open;

  useEffect(() => {
    if (open) {
      setClosing(false);
      const id = requestAnimationFrame(() => setShown(true));
      return () => cancelAnimationFrame(id);
    }
    setShown(false);
    const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setClosing(false);
      return;
    }
    const timer = setTimeout(() => setClosing(false), 210);
    return () => clearTimeout(timer);
  }, [open]);

  if (!open && !closing) return null;
  return (
    <div
      className={`disclosure-panel${shown && open ? " is-open" : ""}${className ? ` ${className}` : ""}`}
      aria-hidden={!open}
      onTransitionEnd={(e) => {
        if (!open && e.target === e.currentTarget && e.propertyName === "grid-template-rows") {
          setClosing(false);
        }
      }}
    >
      <div className="disclosure-inner">{children}</div>
    </div>
  );
}

/** Crisp category icon inside a soft circular node on the activity rail. */
export function StepIcon({ category, state }: { category: StepCategory; state: "running" | "ok" | "failed" | "waiting" | "skipped" }) {
  return (
    <span className={`step-icon step-icon-${state}`} aria-hidden="true">
      <Icon d={STEP_PATHS[category]} size={12} width={1.9} />
    </span>
  );
}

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
export function LiveActivity({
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
  /** Overrides the default ticker text when `entries` is empty (e.g. background subagents). */
  sublabel?: string;
  /** Keep approval-waiting tool rows directly visible in coding sessions. */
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
              <Icon d={CROSS} size={11} />
              failed
            </span>
          ) : (
            visualState === "ok" && (
              <span className="step-check" aria-hidden="true">
                <Icon d={CHECK} size={11} />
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
  if (row.type === "item") return <>{render(row.item)}</>;
  if (row.type === "artifacts") return null;
  if (row.type === "activity") return <MateActivity row={row} render={render} working={working && !!row.live} since={since} actor={actor} />;
  if (row.type === "work") return <WorkGroup entries={row.entries} live={row.live} working={working && row.live} since={since} actor={actor} />;
  if (row.type === "widget") return <>{widget?.(row.tool) ?? null}</>;
  if (row.type === "stopped") return <div className="stopped-mark muted">{row.ms != null ? `Stopped after ${duration(row.ms)}` : "Stopped"}</div>;
  return <TurnFold row={row} render={render} actor={actor} />;
}
