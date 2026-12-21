// TanStack AI (`@tanstack/ai-react/ui`) tool-calling UI implementation.
// Built on `createChatUI` so tool calls, streaming thinking blocks, nested
// subagents, and diff activities are rendered through TanStack AI's typed,
// memoized part dispatch (`toolsComponents`, `subagentsComponents`,
// `activitiesComponents`).
import { createContext, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { createChatUI, type ActivityProps, type SubagentProps, type ToolProps } from "@tanstack/ai-react/ui";
import type { Item, ToolItem } from "../protocol";
import {
  didNotRun,
  duration,
  liveStatus,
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
} from "../thread";
import { CopyButton } from "../CopyButton";
import { EngineIcon } from "../EngineIcon";
import { AgentAvatar } from "../AgentsPage";
import { CHEVRON_RIGHT, CopyBlock, Icon, Markdown } from "../App";
import { CHECK_PATH, CHEVRON_DOWN, CROSS_PATH, Disclosure, Elapsed, StepIcon, actorStyle, type ActivityActor } from "../activityPrimitives";
import { buildChatUIHost, type YardSubagentMetadata, type YardToolMetadata } from "./adapter";

const RenderItemContext = createContext<((item: Item) => ReactNode) | undefined>(undefined);

/** Shared status pill used by every TanStack AI tool & subagent card. */
function LifecyclePill({
  state,
  label,
}: {
  state: "running" | "ok" | "failed" | "waiting" | "skipped";
  label: string;
}) {
  return (
    <span className={`tsai-pill tsai-pill-${state}`}>
      {state === "running" && <span className="tsai-pill-dot" aria-hidden="true" />}
      {state === "ok" && <Icon d={CHECK_PATH} size={10} width={2.4} />}
      {state === "failed" && <Icon d={CROSS_PATH} size={10} width={2.4} />}
      <span>{label}</span>
    </span>
  );
}

/** Reusable TanStack AI tool card registered in `createChatUI`'s
 *  `toolsComponents` map (shared across command, read, edit, search, board,
 *  context, and other tool kinds). */
function TanStackToolCard({ part, result }: ToolProps<any, any>) {
  const [open, setOpen] = useState(false);
  const meta = part.metadata as YardToolMetadata | undefined;
  const entry = meta?.tool;
  const category: StepCategory = meta?.category ?? "other";

  if (!entry) return null;

  const expandable = entry.input != null || !!entry.output;
  const command = stepCommand(entry);
  const skipped = didNotRun(entry);
  const waiting = part.state === "approval-requested" || entry.asked === "waiting";
  const visualState: "running" | "ok" | "failed" | "waiting" | "skipped" = waiting
    ? "waiting"
    : skipped
      ? "skipped"
      : part.state === "input-streaming" || part.state === "awaiting-input" || entry.state === "running"
        ? "running"
        : part.state === "error" || result?.state === "error" || entry.state === "failed"
          ? "failed"
          : "ok";

  const statusLabel =
    visualState === "running"
      ? "Running"
      : visualState === "waiting"
        ? "Waiting"
        : visualState === "skipped"
          ? entry.asked === "denied"
            ? "Denied"
            : "Not answered"
          : visualState === "failed"
            ? "Failed"
            : entry.ms != null
              ? duration(entry.ms)
              : "Done";

  const verb = toolLabel(entry);

  return (
    <div className={`tool tsai-card tsai-card-${visualState}`}>
      <div className="tool-line tsai-card-line">
        <button
          type="button"
          className="btn-quiet tool-row tsai-card-head"
          aria-expanded={open}
          disabled={!expandable}
          onClick={() => setOpen(!open)}
        >
          <StepIcon category={category} state={visualState} />
          <span className="tool-label tsai-card-title">{verb}</span>
          {entry.detail && (
            <code className={category === "command" ? "tsai-code tsai-code-cmd" : "tsai-code"}>
              {category === "command" ? `$ ${entry.detail}` : entry.detail}
            </code>
          )}
          <span className="tsai-card-right">
            <LifecyclePill state={visualState} label={statusLabel} />
            {expandable && (
              <span className={`tool-chevron step-chevron${open ? " open" : ""}`} aria-hidden="true">
                <Icon d={CHEVRON_RIGHT} size={12} />
              </span>
            )}
          </span>
        </button>
        {command && <CopyButton text={command} label="Copy command" />}
      </div>
      {expandable && (
        <Disclosure open={open}>
          <div className="tsai-card-body">
            {entry.input != null && (
              <div className="tsai-io-section">
                <span className="tsai-io-label">Input</span>
                <CopyBlock text={JSON.stringify(entry.input, null, 2)} className="tool-output" label="Copy input" />
              </div>
            )}
            {entry.output && (
              <div className="tsai-io-section">
                <span className="tsai-io-label">Output</span>
                <CopyBlock text={entry.output} className="tool-output" label="Copy output" />
              </div>
            )}
          </div>
        </Disclosure>
      )}
    </div>
  );
}

/** TanStack AI reasoning/thinking part: stays open while streaming and
 *  automatically collapses when thinking finishes (matching TanStack AI's
 *  `ThinkingPart` lifecycle, styled on Crew's design tokens). */
function TanStackReasoningCard({ part }: ActivityProps<any, any>) {
  const data = part.content as { text: string; streaming: boolean; key: string };
  const [open, setOpen] = useState(data.streaming);

  useEffect(() => {
    if (!data.streaming) setOpen(false);
  }, [data.streaming]);

  const line = thoughtLine(data.text);
  const state = data.streaming ? "running" : "ok";

  return (
    <div className={`tool tsai-card tsai-card-thought tsai-card-${state}`}>
      <button type="button" className="btn-quiet tool-row tsai-card-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <StepIcon category="thought" state={state} />
        <span className={`tool-label tsai-card-title${data.streaming ? " shimmer-warm" : ""}`}>
          {data.streaming ? "Thinking" : "Thought"}
        </span>
        {line && <span className="thought-line">{line}</span>}
        <span className="tsai-card-right">
          <LifecyclePill state={state} label={data.streaming ? "Streaming" : "Done"} />
          <span className={`tool-chevron step-chevron${open ? " open" : ""}`} aria-hidden="true">
            <Icon d={CHEVRON_RIGHT} size={12} />
          </span>
        </span>
      </button>
      <Disclosure open={open}>
        <div className="thought tsai-thought-body">
          <Markdown text={data.text} />
        </div>
      </Disclosure>
    </div>
  );
}

/** TanStack AI diff activity renderer (for Mate activity drawers). */
function TanStackDiffActivity({ part }: ActivityProps<any, any>) {
  const render = useContext(RenderItemContext);
  const item = part.content as Item;
  return <div className="step-diff">{render?.(item)}</div>;
}

/** TanStack AI `SubagentProps` card: renders the subagent header pill and
 *  recursively mounts TanStack AI's `<Parts />` slot for nested tool calls. */
function TanStackSubagentCard({ subagent, Parts }: SubagentProps<any, any>) {
  const [open, setOpen] = useState(false);
  const meta = subagent.metadata as unknown as YardSubagentMetadata | undefined;
  const stepCount = meta?.stepCount ?? 0;
  const output = meta?.output;
  const expandable = stepCount > 0 || !!output;
  const state: "running" | "ok" | "failed" =
    subagent.status === "running" ? "running" : subagent.status === "error" ? "failed" : "ok";
  const statusLabel = [
    state === "running" ? "Running" : state === "failed" ? "Failed" : "Done",
    state !== "running" && meta?.ms != null ? duration(meta.ms) : null,
    stepCount ? stepCountLabel(stepCount) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className={`tool agent tsai-card tsai-subagent tsai-card-${state}`}>
      <button
        type="button"
        className="btn-quiet tool-row tsai-card-head"
        aria-expanded={open}
        disabled={!expandable}
        onClick={() => setOpen(!open)}
      >
        <StepIcon category="subagent" state={state} />
        <span className={`tool-label tsai-card-title${state === "running" ? " shimmer-warm" : ""}`}>Mate</span>
        {subagent.description && <span className="agent-what">{subagent.description}</span>}
        {meta?.agentType && <span className="agent-type">{meta.agentType}</span>}
        <span className="tsai-card-right">
          <LifecyclePill state={state} label={statusLabel} />
          {expandable && (
            <span className={`tool-chevron step-chevron${open ? " open" : ""}`} aria-hidden="true">
              <Icon d={CHEVRON_RIGHT} size={12} />
            </span>
          )}
        </span>
      </button>
      {expandable && (
        <Disclosure open={open}>
          <div className="tsai-subagent-body">
            {stepCount > 0 && (
              <div className="tsai-parts-list">
                <Parts />
              </div>
            )}
            {output && <CopyBlock text={output} className="tool-output" label="Copy output" />}
          </div>
        </Disclosure>
      )}
    </div>
  );
}

/** Module-scoped TanStack AI UI kit created via `@tanstack/ai-react/ui`'s
 *  `createChatUI`, binding typed tool, thinking, subagent, and diff widgets. */
const TanStackUI = createChatUI(undefined as any, {
  components: {
    layout: ({ Messages }) => (
      <div className="tsai-deck">
        <Messages />
      </div>
    ),
    message: ({ Parts }) => (
      <div className="tsai-parts-list">
        <Parts />
      </div>
    ),
  },
  partsComponents: {
    fallback: () => null,
  },
  toolsComponents: {
    command: TanStackToolCard,
    read: TanStackToolCard,
    edit: TanStackToolCard,
    search: TanStackToolCard,
    board: TanStackToolCard,
    context: TanStackToolCard,
    other: TanStackToolCard,
  },
  activitiesComponents: {
    reasoning: TanStackReasoningCard,
    diff: TanStackDiffActivity,
  },
  subagentsComponents: {
    subagent: TanStackSubagentCard,
  },
});

/** Renders any list of Switchyard `ActivityItem`s through TanStack AI's
 *  `createChatUI` engine. */
export function TanStackPartsDeck({
  id,
  entries,
  running = false,
  render,
}: {
  id: string;
  entries: ActivityItem[];
  running?: boolean;
  render?(item: Item): ReactNode;
}) {
  const host = useMemo(() => buildChatUIHost(id, entries, running), [id, entries, running]);
  return (
    <RenderItemContext.Provider value={render}>
      <TanStackUI.Chat chat={host} />
    </RenderItemContext.Provider>
  );
}

function ActorBadge({ actor, waiting }: { actor?: ActivityActor; waiting: boolean }) {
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

/** TanStack AI live activity tray: shows the live working header + live
 *  streaming tool cards updating in real time (each transitioning smoothly
 *  from `Running` -> `Done`), collapsible to just the header pill. */
export function TanStackLiveActivity({
  entries,
  since,
  actor,
  render,
  label = "Working",
  sublabel,
}: {
  entries: ActivityItem[];
  since: number | null;
  actor?: ActivityActor;
  render?(item: Item): ReactNode;
  label?: string;
  sublabel?: string;
}) {
  const [expanded, setExpanded] = useState(true);
  const count = entries.length;
  const status = !count && sublabel ? { key: `sub-${sublabel}`, label: sublabel, category: "subagent" as const, waiting: false } : liveStatus(entries);
  const stepText = stepCountLabel(count);

  return (
    <div className="working tsai-live" role="status" style={actorStyle(actor)}>
      <div className="tsai-live-bar">
        {count > 0 ? (
          <button type="button" className="fold-row tsai-head" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            <ActorBadge actor={actor} waiting={status.waiting} />
            <span className="activity-head-label">{label}</span>
            <span className="tsai-badge">{stepText}</span>
            {since != null && (
              <span className="activity-elapsed">
                <Elapsed since={since} />
              </span>
            )}
            <span className={`activity-chevron${expanded ? " open" : ""}`} aria-hidden="true">
              <Icon d={CHEVRON_DOWN} size={13} />
            </span>
          </button>
        ) : (
          <div className="fold-row fold-row-static tsai-head">
            <ActorBadge actor={actor} waiting={status.waiting} />
            <span className="activity-head-label shimmer-warm">{status.label}</span>
            {since != null && (
              <span className="activity-elapsed">
                <Elapsed since={since} />
              </span>
            )}
          </div>
        )}
      </div>

      {count > 0 && (
        <Disclosure open={expanded}>
          <TanStackPartsDeck id="live-turn" entries={entries} running render={render} />
        </Disclosure>
      )}
    </div>
  );
}

/** TanStack AI finished turn disclosure for coding sessions. */
export function TanStackTurnFold({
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

  if (row.inline) {
    return (
      <div className="fold" style={actorStyle(actor)}>
        <div className="fold-row fold-row-static tsai-head">
          <span className="activity-head-label">{label}</span>
          {count && <span className="tsai-badge">{count}</span>}
          {row.summary && <span className="muted">· {row.summary}</span>}
        </div>
      </div>
    );
  }

  return (
    <div className="fold" style={actorStyle(actor)}>
      <button type="button" className="fold-row tsai-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="activity-head-label">{label}</span>
        {count && <span className="tsai-badge">{count}</span>}
        {row.summary && <span className="muted fold-summary">· {row.summary}</span>}
        <span className={`activity-chevron${open ? " open" : ""}`} aria-hidden="true">
          <Icon d={CHEVRON_DOWN} size={13} />
        </span>
      </button>
      <Disclosure open={open}>
        <div className="fold-body">
          {row.rows.map((r) =>
            r.type === "work" ? (
              <TanStackPartsDeck key={r.key} id={r.key} entries={r.entries} render={render} />
            ) : (
              <TanStackActivityRow key={r.key} row={r} render={render} actor={actor} />
            ),
          )}
        </div>
      </Disclosure>
    </div>
  );
}

/** TanStack AI mate conversation activity component. */
export function TanStackMateActivity({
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
    return <TanStackLiveActivity entries={row.entries} since={since} actor={actor} render={render} />;
  }

  const count = stepCountLabel(row.entries.length);
  return (
    <div className="work mate-activity" style={actorStyle(actor)}>
      <button type="button" className="fold-row work-toggle tsai-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="activity-head-label">Activity</span>
        {count && <span className="tsai-badge">{count}</span>}
        {row.ms != null && <span className="activity-elapsed">{duration(row.ms)}</span>}
        {row.failed && <LifecyclePill state="failed" label="Failed step" />}
        <span className={`activity-chevron${open ? " open" : ""}`} aria-hidden="true">
          <Icon d={CHEVRON_DOWN} size={13} />
        </span>
      </button>
      <Disclosure open={open}>
        <TanStackPartsDeck id={row.key} entries={row.entries} render={render} />
      </Disclosure>
    </div>
  );
}

/** TanStack AI work group for interleaved steps between messages. */
export function TanStackWorkGroup({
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
    return <TanStackLiveActivity entries={entries} since={since} actor={actor} />;
  }

  if (entries.length === 1) {
    return <TanStackPartsDeck id={entries[0].key} entries={entries} />;
  }

  const summary = summarize(entries) || "Worked";
  const count = !summaryNamesSteps(summary) ? stepCountLabel(entries.length) : "";

  return (
    <div className="work">
      <button type="button" className="fold-row work-toggle tsai-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{summary}</span>
        {count && <span className="tsai-badge">{count}</span>}
        <span className={`activity-chevron${open ? " open" : ""}`} aria-hidden="true">
          <Icon d={CHEVRON_DOWN} size={13} />
        </span>
      </button>
      <Disclosure open={open}>
        <TanStackPartsDeck id={entries[0].key} entries={entries} />
      </Disclosure>
    </div>
  );
}

/** Unified dispatcher for TanStack AI mode. */
export function TanStackActivityRow({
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
  if (row.type === "activity") return <TanStackMateActivity row={row} render={render} working={working && !!row.live} since={since} actor={actor} />;
  if (row.type === "work") return <TanStackWorkGroup entries={row.entries} live={row.live} working={working && row.live} since={since} actor={actor} />;
  if (row.type === "widget") return <>{widget?.(row.tool) ?? null}</>;
  if (row.type === "stopped") return <div className="stopped-mark muted">{row.ms != null ? `Stopped after ${duration(row.ms)}` : "Stopped"}</div>;
  return <TanStackTurnFold row={row} render={render} actor={actor} />;
}
