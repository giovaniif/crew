// Design with Claude (docs/VISUAL_TOOLS.md, W1): the card an agent posts
// with `design_with_claude` (D1), and the brief the owner writes or edits
// before a Claude design sub-session starts (D2). Nothing starts until he
// picks; the design runs beside the session, which keeps working.
import { useEffect, useState } from "react";
import { EngineIcon } from "./EngineIcon";
import { ENGINE_NAME } from "./engines";
import type { DesignAccount, DesignBrief, DesignState, Item, SessionMeta } from "./protocol";
import { accountName, accountOf } from "./accounts";
import { SelectPicker } from "./SelectPicker";
import { useEscape } from "./App";
import { hostOf, type Actions, type State } from "./store";

type Card = Extract<Item, { kind: "design" }>;

export const DESIGN_SIZES: { id: string; name: string; size: string }[] = [
  { id: "desktop", name: "Desktop", size: "1440 × 900" },
  { id: "iphone", name: "iPhone", size: "390 × 844" },
];

const sizeName = (id: string) => DESIGN_SIZES.find((s) => s.id === id)?.name ?? id;

/** "2 screens · Desktop and iPhone · 3 directions". */
export function briefSummary(b: DesignBrief): string {
  const parts: string[] = [];
  if (b.screens.length) parts.push(b.screens.length === 1 ? b.screens[0] : `${b.screens.length} screens`);
  if (b.sizes.length) parts.push(b.sizes.map(sizeName).join(" and "));
  parts.push(b.directions === 1 ? "1 direction" : `${b.directions} directions`);
  return parts.join(" · ");
}

/** "Work · 62% left", "Old client · can't design". */
export function accountLabel(a: DesignAccount): string {
  if (a.available === false) return `${a.name} · can't design`;
  if (typeof a.used === "number") return `${a.name} · ${Math.max(0, Math.round((1 - a.used) * 100))}% left`;
  return a.name;
}

/** The accounts a design could run on, with yardd's suggestion picked. */
function useDesignAccounts(sessionId: string, actions: Actions) {
  const [rows, setRows] = useState<DesignAccount[] | null>(null);
  const [account, setAccount] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void actions.designAccounts(sessionId).then((r) => {
      if (!live) return;
      if ("error" in r) return setError(r.error);
      setRows(r.accounts);
      const usable = r.accounts.filter((a) => a.available !== false);
      setAccount(r.suggested ?? usable[0]?.account ?? "");
    });
    return () => {
      live = false;
    };
  }, [sessionId]);
  const usable = (rows ?? []).filter((a) => a.available !== false);
  return { rows, usable, account, setAccount, error };
}

export function DesignCard({ item, meta, state, actions }: { item: Card; meta: SessionMeta; state: State; actions: Actions }) {
  const engine = ENGINE_NAME[meta.engine];
  if (item.outcome === "started") {
    const child = item.session ? state.sessions[item.session] : undefined;
    // Its live card follows, from the note the start leaves.
    if (child?.kind === "design") return null;
    return (
      <div className="connect-line design-line" role="status">
        <EngineIcon engine="claude" size={16} />
        <span>Claude design sub-session started.</span>
        {item.session && (
          <button className="btn-text btn-small" onClick={() => actions.go({ page: "session", id: item.session! })}>
            Open{child ? ` ${child.title}` : ""}
          </button>
        )}
      </div>
    );
  }
  if (item.outcome === "declined") {
    return (
      <div className="connect-line design-line muted" role="status">
        <EngineIcon engine="claude" size={16} />
        <span>Kept the design in {engine}. The agent was told.</span>
      </div>
    );
  }
  return <OpenCard item={item} meta={meta} state={state} actions={actions} />;
}

function OpenCard({ item, meta, state, actions }: { item: Card; meta: SessionMeta; state: State; actions: Actions }) {
  const engine = ENGINE_NAME[meta.engine];
  const accounts = useDesignAccounts(meta.id, actions);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const brief: DesignBrief = { brief: item.brief, screens: item.screens, sizes: item.sizes, directions: item.directions, files: item.files };
  const start = async () => {
    setBusy(true);
    setError(null);
    const r = await actions.startDesign(meta.id, brief, accounts.account, item.requestId);
    setBusy(false);
    if ("error" in r) setError(r.error);
  };
  const none = accounts.rows !== null && accounts.usable.length === 0;
  return (
    <div className="connect design-card" role="group" aria-label="Design with Claude">
      <div className="connect-head">
        <span className="design-mark" aria-hidden="true"><EngineIcon engine="claude" size={18} /></span>
        <div className="connect-title">
          <strong>This is design work</strong>
          <span className="muted">Claude has the design taste: start a Claude design sub-session?</span>
        </div>
      </div>
      <div className="design-brief">
        <div className="design-brief-head">
          <span className="muted small">Brief, drafted by {engine}</span>
          <button className="btn-text btn-small" onClick={() => setEditing(true)}>Edit</button>
        </div>
        <p className="design-brief-text">{item.brief}</p>
        <span className="muted small">{briefSummary(brief)}</span>
      </div>
      {item.files.length > 0 && (
        <div className="design-files" aria-label="Files for the designer">
          {item.files.map((f) => <code key={f} className="design-file" title={f}>{f.split("/").pop()}</code>)}
        </div>
      )}
      <div className="design-run">
        {accounts.rows === null && !accounts.error && <span className="muted small" role="status">Checking Claude accounts…</span>}
        {accounts.error && <span className="bad small" role="alert">{accounts.error}</span>}
        {accounts.usable.length > 0 && (
          <SelectPicker label="Design account" value={accounts.account} onChange={accounts.setAccount} options={accounts.usable.map((a) => ({ value: a.account, label: accountLabel(a) }))} />
        )}
        {none && <span className="muted small">No Claude account here can make Claude Design projects.</span>}
        <span className="muted small">Opus 5.5</span>
      </div>
      {error && <div className="small error-line" role="alert">{error}</div>}
      <div className="connect-actions">
        <button className="btn-primary btn-claude" disabled={busy || !accounts.account || none} onClick={() => void start()}>
          {busy ? "Starting…" : "Design with Claude"}
        </button>
        <button className="btn" disabled={busy} onClick={() => actions.declineDesign(meta.id, item.requestId)}>Keep it in {engine}</button>
      </div>
      {editing && (
        <DesignBriefDialog session={meta} state={state} actions={actions} initial={brief} requestId={item.requestId} drafter={engine} onClose={() => setEditing(false)} />
      )}
    </div>
  );
}

const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean);

/** D2: the brief, the account and what comes back, before a design starts. */
export function DesignBriefDialog({ session, state, actions, initial, requestId, drafter, onClose }: {
  session: SessionMeta;
  state: State;
  actions: Actions;
  initial?: DesignBrief;
  /** The agent's card this answers, when it came from one. */
  requestId?: string;
  /** Who drafted `initial`. */
  drafter?: string;
  onClose(): void;
}) {
  useEscape(true, onClose);
  const accounts = useDesignAccounts(session.id, actions);
  const [goal, setGoal] = useState(initial?.brief ?? "");
  const [screens, setScreens] = useState((initial?.screens ?? []).join("\n"));
  const [sizes, setSizes] = useState<string[]>(initial?.sizes.length ? initial.sizes : ["desktop", "iphone"]);
  const [directions, setDirections] = useState(initial?.directions ?? 2);
  const [files, setFiles] = useState((initial?.files ?? []).join("\n"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const engine = ENGINE_NAME[session.engine];
  const ready = goal.trim() && sizes.length > 0 && accounts.account && !busy;
  const submit = async () => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    const r = await actions.startDesign(session.id, { brief: goal.trim(), screens: lines(screens), sizes, directions, files: lines(files) }, accounts.account, requestId);
    setBusy(false);
    if ("error" in r) setError(r.error);
    else onClose();
  };
  const toggleSize = (id: string) => setSizes((now) => (now.includes(id) ? now.filter((s) => s !== id) : DESIGN_SIZES.map((s) => s.id).filter((s) => s === id || now.includes(s))));
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="modal design-dialog" role="dialog" aria-modal="true" aria-label="Brief for Claude"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="modal-head">
          <EngineIcon engine="claude" size={18} />
          <div className="design-dialog-title">
            <h2>Brief for Claude</h2>
            <span className="muted small">A new design sub-session under {session.title}{drafter ? `, from ${drafter}'s draft` : ""}</span>
          </div>
        </div>
        <div className="design-field">
          <span className="muted small">Account</span>
          {accounts.rows === null && !accounts.error && <span className="muted small" role="status">Checking Claude accounts…</span>}
          {accounts.error && <span className="bad small" role="alert">{accounts.error}</span>}
          {accounts.rows && (
            <div className="design-accounts" role="radiogroup" aria-label="Design account">
              {accounts.rows.map((a) => (
                <label key={a.account} className={`design-account ${a.available === false ? "off" : ""}`}>
                  <input type="radio" name="design-account" value={a.account} checked={accounts.account === a.account} disabled={a.available === false} onChange={() => accounts.setAccount(a.account)} />
                  <EngineIcon engine="claude" size={14} />
                  <span className="design-account-name">{a.name}</span>
                  <span className="muted small">{a.available === false ? "Can't make Claude Design projects" : typeof a.used === "number" ? `${Math.max(0, Math.round((1 - a.used) * 100))}% left` : ""}</span>
                  {a.available === true && <span className="design-ok small">Design available</span>}
                </label>
              ))}
            </div>
          )}
          <span className="muted small">The project lives in this account's claude.ai. The account cannot change during the design.</span>
        </div>
        <label className="design-field">
          <span className="muted small">Goal</span>
          <textarea className="field" aria-label="Goal" rows={4} value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="What to design, for whom, and what good looks like. Name what must not change." autoFocus />
        </label>
        <div className="design-two">
          <label className="design-field">
            <span className="muted small">Screens, one per line</span>
            <textarea className="field" aria-label="Screens" rows={3} value={screens} onChange={(e) => setScreens(e.target.value)} placeholder={"Billing overview\nInvoices, empty state"} />
          </label>
          <div className="design-field">
            <span className="muted small">Sizes</span>
            <div className="design-sizes">
              {DESIGN_SIZES.map((s) => (
                <label key={s.id} className="design-size">
                  <input type="checkbox" checked={sizes.includes(s.id)} onChange={() => toggleSize(s.id)} />
                  <span>{s.name}</span>
                  <span className="muted small">{s.size}</span>
                </label>
              ))}
            </div>
            <span className="muted small">Directions</span>
            <div className="segmented design-directions" role="group" aria-label="Directions">
              {[1, 2, 3, 4].map((n) => (
                <button key={n} type="button" aria-pressed={directions === n} onClick={() => setDirections(n)}>{n}</button>
              ))}
            </div>
          </div>
        </div>
        <label className="design-field">
          <span className="muted small">Files to read first, one per line</span>
          <textarea className="field mono" aria-label="Files to read first" rows={2} value={files} onChange={(e) => setFiles(e.target.value)} placeholder="src/routes/billing/BillingPage.tsx" />
        </label>
        {error && <div className="small error-line" role="alert">{error}</div>}
        <div className="row design-foot">
          <span className="muted small">The result comes back to {session.title} for {engine} to build.</span>
          <span className="spacer" />
          <button type="button" className="btn-text" onClick={onClose}>Cancel</button>
          <button className="btn-primary btn-claude" disabled={!ready}>{busy ? "Starting…" : "Start design"}</button>
        </div>
      </form>
    </div>
  );
}

// D3: the design session, live, in the thread of the session it designs for.

export type SlotState = "ready" | "drafting" | "waiting" | "missing";
export interface Slot {
  name: string;
  label: string;
  state: SlotState;
  /** Which saved round shows it, 0 for the draft on disk, null for none. */
  round: number | null;
}

/** "A-desktop.html" → "A · desktop", "C-iphone.html" → "C · iPhone". */
export function frameLabel(name: string): string {
  const base = name.replace(/\.html$/, "");
  const m = /^([A-Z])-(desktop|iphone)$/.exec(base);
  return m ? `${m[1]} · ${m[2] === "iphone" ? "iPhone" : "desktop"}` : base;
}

/** Each frame the brief asked for (direction × size), and where it stands.
 *  While the session works, `ready` frames are this round's so far and the
 *  first missing one is being drawn; between turns, the last round shows. */
export function designProgress(d: DesignState, running: boolean) {
  const last = d.rounds[d.rounds.length - 1];
  const saved = new Set(last?.frames.map((f) => f.name) ?? []);
  const ready = new Set(running ? d.ready ?? [] : []);
  const grid: string[] = [];
  if (d.directions && d.sizes?.length)
    for (const letter of "ABCD".slice(0, d.directions)) for (const size of d.sizes) grid.push(`${letter}-${size}.html`);
  const extra = [...(last?.frames.map((f) => f.name) ?? []), ...ready].filter((n, i, all) => !grid.includes(n) && all.indexOf(n) === i);
  const names = [...grid, ...extra];
  let drafting = false;
  const slots: Slot[] = names.map((name) => {
    if (ready.has(name)) return { name, label: frameLabel(name), state: "ready", round: 0 };
    const round = saved.has(name) ? last!.round : null;
    if (!running) return { name, label: frameLabel(name), state: round ? "ready" : "missing", round };
    const state: SlotState = drafting ? "waiting" : "drafting";
    drafting = true;
    return { name, label: frameLabel(name), state, round };
  });
  const total = grid.length || names.length;
  const done = slots.filter((s) => s.state === "ready" && (grid.length === 0 || grid.includes(s.name))).length;
  const next = slots.find((s) => s.state === "drafting")?.label ?? null;
  return { slots, done, total, next, round: last?.round ?? null };
}

/** A frame, small: its HTML in an opaque sandbox with no scripts. */
function Thumb({ child, slot, actions }: { child: SessionMeta; slot: Slot; actions: Actions }) {
  const [html, setHtml] = useState<string | null>(null);
  const version = slot.round === 0 ? (child.design?.ready ?? []).join() + child.updatedAt : String(slot.round);
  useEffect(() => {
    if (slot.round === null) return setHtml(null);
    let live = true;
    void actions.designFrame(child.id, slot.round, slot.name).then((r) => live && setHtml("html" in r ? r.html : null));
    return () => {
      live = false;
    };
  }, [child.id, slot.name, slot.round, version]);
  const phone = slot.name.includes("iphone");
  return (
    <figure className={`design-thumb ${phone ? "phone" : ""} ${slot.state}`}>
      <div className="design-thumb-box">
        {html != null ? (
          <iframe title={slot.label} sandbox="" referrerPolicy="no-referrer" srcDoc={html} tabIndex={-1} aria-hidden="true" />
        ) : slot.state === "drafting" ? (
          <span className="design-spin" aria-hidden="true" />
        ) : null}
      </div>
      <figcaption className="muted small">{slot.label}</figcaption>
    </figure>
  );
}

export function DesignLive({ child, state, actions }: { child: SessionMeta; state: State; actions: Actions }) {
  const d: DesignState = child.design ?? { rounds: [] };
  const running = child.status === "running";
  const p = designProgress(d, running);
  const account = accountName(state.accounts[hostOf(child)], "claude", accountOf(child));
  const open = () => actions.go({ page: "session", id: child.id });
  const headline = running
    ? p.round ? `Revising, round ${p.round + 1}…` : d.directions ? `Drafting ${d.directions === 1 ? "1 direction" : `${d.directions} directions`}…` : "Designing…"
    : child.status === "error" ? "Stopped" : p.round ? `Round ${p.round} ready` : "No frames yet";
  return (
    <div className="connect design-live" role="group" aria-label={`Design: ${child.title}`}>
      <div className="design-live-head">
        <EngineIcon engine="claude" size={16} />
        <strong className="design-live-title">{child.title}</strong>
        <span className="design-badge">design</span>
        <span className="muted small">Claude · Opus 5.5 · {account}</span>
        <span className="spacer" />
        {d.url && (
          <a className="small design-out" href={d.url} target="_blank" rel="noopener noreferrer">Open in Claude Design ↗</a>
        )}
      </div>
      <div className="design-live-status">
        {running && <span className="design-spin" aria-hidden="true" />}
        <strong>{headline}</strong>
        {running && p.next && <span className="muted small">{p.next} next</span>}
        <span className="spacer" />
        {p.total > 0 && (
          <span className="muted small mono" role="status">
            {p.done} of {p.total} frames
          </span>
        )}
      </div>
      {p.total > 0 && (
        <div className="design-steps" aria-hidden="true">
          {Array.from({ length: p.total }, (_, i) => <span key={i} className={i < p.done ? "done" : ""} />)}
        </div>
      )}
      {p.slots.length > 0 && (
        <div className="design-thumbs">
          {p.slots.map((s) => <Thumb key={s.name} child={child} slot={s} actions={actions} />)}
        </div>
      )}
      <div className="design-live-foot">
        <button className="btn btn-small" onClick={open}>{running ? "Review so far" : "Review"}</button>
        <button className="btn-text btn-small" onClick={open}>Message Claude</button>
        <span className="spacer" />
        {running && p.total > 0 && <span className="muted small">You'll get a card here when all {p.total} are ready</span>}
      </div>
    </div>
  );
}
