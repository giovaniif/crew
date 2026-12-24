import { useEffect, useRef, useState } from "react";
import { AnchoredPopover } from "./AnchoredPopover";
import { Icon, useEscape } from "./App";
import { accountName, accountOf, DEFAULT_ACCOUNT, usageForAccount } from "./accounts";
import { EngineIcon } from "./EngineIcon";
import { ENGINE_NAME } from "./engines";
import type { DesignAccount, DesignBrief, DesignState, EngineStates, Item, SessionMeta, Usage } from "./protocol";
import { type Actions, hostOf, type State } from "./store";
import { type Level, metersFor } from "./usage";

type Card = Extract<Item, { kind: "design" }>;

export const DESIGN_SIZES: { id: string; name: string; size: string }[] = [
  { id: "desktop", name: "Desktop", size: "1440 × 900" },
  { id: "iphone", name: "iPhone", size: "390 × 844" },
];

const sizeName = (id: string) => DESIGN_SIZES.find((s) => s.id === id)?.name ?? id;

export function briefSummary(b: DesignBrief): string {
  const parts: string[] = [];
  if (b.screens.length) parts.push(b.screens.length === 1 ? b.screens[0] : `${b.screens.length} screens`);
  if (b.sizes.length) parts.push(b.sizes.map(sizeName).join(" and "));
  parts.push(b.directions === 1 ? "1 direction" : `${b.directions} directions`);
  return parts.join(" · ");
}

function useDesignAccounts(sessionId: string, actions: Actions) {
  const [rows, setRows] = useState<DesignAccount[] | null>(null);
  const [account, setAccount] = useState("");
  const [last, setLast] = useState<string | null>(null);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void actions.designAccounts(sessionId).then((r) => {
      if (!live) return;
      if ("error" in r) return setError(r.error);
      setRows(r.accounts);
      setLast(r.last);
      const usable = r.accounts.filter((a) => a.available !== false);
      setAccount(r.suggested ?? usable[0]?.account ?? "");
    });
    return () => {
      live = false;
    };
  }, [sessionId]);
  const usable = (rows ?? []).filter((a) => a.available !== false);
  return { rows, usable, account, setAccount, error, last, remember, setRemember };
}

type Accounts = ReturnType<typeof useDesignAccounts>;

const PLANS: Record<string, string> = { max: "Max", team: "Team", pro: "Pro", enterprise: "Enterprise" };

export function planName(type: string | null | undefined): string | null {
  if (!type) return null;
  return `Claude ${PLANS[type] ?? type[0].toUpperCase() + type.slice(1)}`;
}

const timeOfDay = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export interface AccountFacts {
  plan: string | null;
  login: string | null;
  loggedOut: boolean;
  meters: { label: "5h" | "Week"; left: number; level: Level; resetsAt: number | null }[];
  low: string | null;
}

export function accountFacts(account: string, engines: EngineStates | undefined, usage: Usage, now: number): AccountFacts {
  const e = account === DEFAULT_ACCOUNT ? engines?.claude : engines?.accounts?.[account];
  const meters = metersFor("claude", usageForAccount(usage, "claude", account), now)
    .filter((m) => m.key === "five_hour" || m.key === "seven_day")
    .map((m) => ({
      label: m.key === "five_hour" ? ("5h" as const) : ("Week" as const),
      left: Math.round(100 - m.percent),
      level: m.level,
      resetsAt: m.resetsAt,
    }));
  const tight = meters.find((m) => m.level !== "ok");
  const low = tight
    ? `Low on ${tight.label === "5h" ? "5-hour" : "weekly"} usage${tight.resetsAt ? `, resets ${timeOfDay.format(tight.resetsAt)}` : ""}`
    : null;
  return { plan: planName(e?.plan), login: e?.loggedIn ? (e.account ?? null) : null, loggedOut: e?.loggedIn === false, meters, low };
}

const repoName = (meta: SessionMeta) => (meta.repo || meta.cwd).replace(/\/+$/, "").split("/").pop() || meta.cwd;

function AccountList({ accounts, meta, state, actions, onPick }: { accounts: Accounts; meta: SessionMeta; state: State; actions: Actions; onPick?(): void }) {
  const host = hostOf(meta);
  const now = Date.now();
  return (
    <div className="design-accounts" role="radiogroup" aria-label="Design account">
      {(accounts.rows ?? []).map((a) => {
        const f = accountFacts(a.account, state.engines[host], state.usage[host] ?? {}, now);
        const off = a.available === false || f.loggedOut;
        return (
          <label key={a.account} className={`design-account ${off ? "off" : ""}`}>
            <input
              type="radio"
              name={`design-account-${meta.id}`}
              value={a.account}
              checked={accounts.account === a.account}
              disabled={off}
              onChange={() => {
                accounts.setAccount(a.account);
                onPick?.();
              }}
            />
            <span className="design-account-main">
              <span className="design-account-top">
                <span className="design-account-name">{a.name}</span>
                {f.login && (
                  <span className="muted small mono design-login" title={f.login}>
                    {f.login}
                  </span>
                )}
                {f.plan && <span className="design-plan small">{f.plan}</span>}
              </span>
              {f.meters.length > 0 && !f.loggedOut && (
                <span className="design-meters small">
                  {f.meters.map((m) => (
                    <span key={m.label} className="design-meter">
                      <span className="muted">{m.label}</span>
                      <span className={`design-bar ${m.level}`} aria-hidden="true">
                        <span style={{ width: `${m.left}%` }} />
                      </span>
                      <span>{m.left}% left</span>
                    </span>
                  ))}
                </span>
              )}
              {f.loggedOut ? (
                <span className="bad small">
                  Not logged in ·{" "}
                  <button type="button" className="btn-text btn-small design-relogin" onClick={() => actions.go({ page: "hosts", tab: "engines" })}>
                    Log in
                  </button>
                </span>
              ) : a.available === false ? (
                <span className="muted small">Can't make Claude Design projects</span>
              ) : a.available === true ? (
                <span className="design-ok small">Design available</span>
              ) : (
                <span className="muted small">Checking whether it can design…</span>
              )}
              {f.low && !off && <span className="design-low small">{f.low}</span>}
            </span>
          </label>
        );
      })}
    </div>
  );
}

function RememberBox({ accounts, meta }: { accounts: Accounts; meta: SessionMeta }) {
  return (
    <label className="design-remember small">
      <input type="checkbox" checked={accounts.remember} onChange={(e) => accounts.setRemember(e.target.checked)} />
      Remember for {repoName(meta)}
    </label>
  );
}

const ORG_NOTE = "The project lives in this account's claude.ai. Teammates in its organization may see it.";

function AccountPicker({ accounts, meta, state, actions }: { accounts: Accounts; meta: SessionMeta; state: State; actions: Actions }) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const row = accounts.rows?.find((a) => a.account === accounts.account);
  const plan = row ? accountFacts(row.account, state.engines[hostOf(meta)], {}, 0).plan : null;
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="btn select-trigger design-pick"
        aria-label="Design account"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <EngineIcon engine="claude" size={14} />
        <span>{row ? `${row.name}${plan ? ` · ${plan}` : ""}` : "Pick an account"}</span>
        <Icon d="m6 9 6 6 6-6" size={12} />
      </button>
      {open && (
        <AnchoredPopover anchor={anchor} label="Design account" variant="select-panel design-pop" onClose={() => setOpen(false)}>
          <div className="design-pop-head">
            <strong>Design account</strong>
            {accounts.last && <span className="muted small">Last used for design in {repoName(meta)}</span>}
          </div>
          <AccountList accounts={accounts} meta={meta} state={state} actions={actions} onPick={() => setOpen(false)} />
          <p className="muted small design-pop-note">{ORG_NOTE}</p>
          <RememberBox accounts={accounts} meta={meta} />
        </AnchoredPopover>
      )}
    </>
  );
}

export function DesignCard({ item, meta, state, actions }: { item: Card; meta: SessionMeta; state: State; actions: Actions }) {
  const engine = ENGINE_NAME[meta.engine];
  if (item.outcome === "started") {
    const child = item.session ? state.sessions[item.session] : undefined;
    if (child?.kind === "design") return null;
    return (
      <div className="connect-line design-line" role="status">
        <EngineIcon engine="claude" size={16} />
        <span>Claude design sub-session started.</span>
        {item.session && (
          <button type="button" className="btn-text btn-small" onClick={() => actions.go({ page: "session", id: item.session! })}>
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
    const r = await actions.startDesign(meta.id, brief, accounts.account, item.requestId, accounts.remember);
    setBusy(false);
    if ("error" in r) setError(r.error);
  };
  const none = accounts.rows !== null && accounts.usable.length === 0;
  return (
    <div className="connect design-card" role="group" aria-label="Design with Claude">
      <div className="connect-head">
        <span className="design-mark" aria-hidden="true">
          <EngineIcon engine="claude" size={18} />
        </span>
        <div className="connect-title">
          <strong>This is design work</strong>
          <span className="muted">Claude has the design taste: start a Claude design sub-session?</span>
        </div>
      </div>
      <div className="design-brief">
        <div className="design-brief-head">
          <span className="muted small">Brief, drafted by {engine}</span>
          <button type="button" className="btn-text btn-small" onClick={() => setEditing(true)}>
            Edit
          </button>
        </div>
        <p className="design-brief-text">{item.brief}</p>
        <span className="muted small">{briefSummary(brief)}</span>
      </div>
      {item.files.length > 0 && (
        <div className="design-files" aria-label="Files for the designer">
          {item.files.map((f) => (
            <code key={f} className="design-file" title={f}>
              {f.split("/").pop()}
            </code>
          ))}
        </div>
      )}
      <div className="design-run">
        {accounts.rows === null && !accounts.error && (
          <span className="muted small" role="status">
            Checking Claude accounts…
          </span>
        )}
        {accounts.error && (
          <span className="bad small" role="alert">
            {accounts.error}
          </span>
        )}
        {accounts.usable.length > 0 && <AccountPicker accounts={accounts} meta={meta} state={state} actions={actions} />}
        {none && <span className="muted small">No Claude account here can make Claude Design projects.</span>}
        <span className="muted small">Opus 5.5</span>
      </div>
      {error && (
        <div className="small error-line" role="alert">
          {error}
        </div>
      )}
      <div className="connect-actions">
        <button type="button" className="btn-primary btn-claude" disabled={busy || !accounts.account || none} onClick={() => void start()}>
          {busy ? "Starting…" : "Design with Claude"}
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => actions.declineDesign(meta.id, item.requestId)}>
          Keep it in {engine}
        </button>
      </div>
      {editing && (
        <DesignBriefDialog
          session={meta}
          state={state}
          actions={actions}
          initial={brief}
          requestId={item.requestId}
          drafter={engine}
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  );
}

const lines = (text: string) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

export function DesignBriefDialog({
  session,
  state,
  actions,
  initial,
  requestId,
  drafter,
  onClose,
}: {
  session: SessionMeta;
  state: State;
  actions: Actions;
  initial?: DesignBrief;
  requestId?: string;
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
    const r = await actions.startDesign(
      session.id,
      { brief: goal.trim(), screens: lines(screens), sizes, directions, files: lines(files) },
      accounts.account,
      requestId,
      accounts.remember,
    );
    setBusy(false);
    if ("error" in r) setError(r.error);
    else onClose();
  };
  const toggleSize = (id: string) =>
    setSizes((now) => (now.includes(id) ? now.filter((s) => s !== id) : DESIGN_SIZES.map((s) => s.id).filter((s) => s === id || now.includes(s))));
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="modal design-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Brief for Claude"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="modal-head">
          <EngineIcon engine="claude" size={18} />
          <div className="design-dialog-title">
            <h2>Brief for Claude</h2>
            <span className="muted small">
              A new design sub-session under {session.title}
              {drafter ? `, from ${drafter}'s draft` : ""}
            </span>
          </div>
        </div>
        <div className="design-field">
          <span className="muted small">Account</span>
          {accounts.rows === null && !accounts.error && (
            <span className="muted small" role="status">
              Checking Claude accounts…
            </span>
          )}
          {accounts.error && (
            <span className="bad small" role="alert">
              {accounts.error}
            </span>
          )}
          {accounts.rows && <AccountList accounts={accounts} meta={session} state={state} actions={actions} />}
          {accounts.rows && <RememberBox accounts={accounts} meta={session} />}
          <span className="muted small">{ORG_NOTE} The account cannot change during the design.</span>
        </div>
        <label className="design-field">
          <span className="muted small">Goal</span>
          <textarea
            className="field"
            aria-label="Goal"
            rows={4}
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="What to design, for whom, and what good looks like. Name what must not change."
            autoFocus
          />
        </label>
        <div className="design-two">
          <label className="design-field">
            <span className="muted small">Screens, one per line</span>
            <textarea
              className="field"
              aria-label="Screens"
              rows={3}
              value={screens}
              onChange={(e) => setScreens(e.target.value)}
              placeholder={"Billing overview\nInvoices, empty state"}
            />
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
                <button key={n} type="button" aria-pressed={directions === n} onClick={() => setDirections(n)}>
                  {n}
                </button>
              ))}
            </div>
          </div>
        </div>
        <label className="design-field">
          <span className="muted small">Files to read first, one per line</span>
          <textarea
            className="field mono"
            aria-label="Files to read first"
            rows={2}
            value={files}
            onChange={(e) => setFiles(e.target.value)}
            placeholder="src/routes/billing/BillingPage.tsx"
          />
        </label>
        {error && (
          <div className="small error-line" role="alert">
            {error}
          </div>
        )}
        <div className="row design-foot">
          <span className="muted small">
            The result comes back to {session.title} for {engine} to build.
          </span>
          <span className="spacer" />
          <button type="button" className="btn-text" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary btn-claude" disabled={!ready}>
            {busy ? "Starting…" : "Start design"}
          </button>
        </div>
      </form>
    </div>
  );
}

export type SlotState = "ready" | "drafting" | "waiting" | "missing";
export interface Slot {
  name: string;
  label: string;
  state: SlotState;
  round: number | null;
}

export function frameLabel(name: string): string {
  const base = name.replace(/\.html$/, "");
  const m = /^([A-Z])-(desktop|iphone)$/.exec(base);
  return m ? `${m[1]} · ${m[2] === "iphone" ? "iPhone" : "desktop"}` : base;
}

export function designProgress(d: DesignState, running: boolean) {
  const last = d.rounds[d.rounds.length - 1];
  const saved = new Set(last?.frames.map((f) => f.name) ?? []);
  const ready = new Set(running ? (d.ready ?? []) : []);
  const grid: string[] = [];
  if (d.directions && d.sizes?.length) for (const letter of "ABCD".slice(0, d.directions)) for (const size of d.sizes) grid.push(`${letter}-${size}.html`);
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

const WINDOW_NAME: Record<string, string> = { five_hour: "5-hour", seven_day: "weekly" };

export function limitTitle(account: string, limit: { window: string | null; resetsAt: number | null }): string {
  const name = (limit.window && WINDOW_NAME[limit.window]) ?? "usage";
  const at = typeof limit.resetsAt === "number" ? ` (resets ${timeOfDay.format(limit.resetsAt > 1e12 ? limit.resetsAt : limit.resetsAt * 1000)})` : "";
  return `${account} hit its ${name} limit${at}`;
}

export function continueOn(rows: DesignAccount[], current: string): DesignAccount | null {
  const left = (a: DesignAccount) => (typeof a.used === "number" ? a.used : 0.5);
  return rows.filter((a) => a.account !== current && a.available !== false).sort((a, b) => left(a) - left(b))[0] ?? null;
}

function OutOfUsage({
  child,
  account,
  progress,
  state,
  actions,
}: {
  child: SessionMeta;
  account: string;
  progress: ReturnType<typeof designProgress>;
  state: State;
  actions: Actions;
}) {
  const limit = child.design!.limit!;
  const accounts = useDesignAccounts(child.id, actions);
  const [waiting, setWaiting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const to = accounts.rows ? continueOn(accounts.rows, accountOf(child)) : null;
  const facts = to ? accountFacts(to.account, state.engines[hostOf(child)], state.usage[hostOf(child)] ?? {}, Date.now()) : null;
  const go = async () => {
    if (!to) return;
    setBusy(true);
    setError(null);
    const r = await actions.continueDesign(child.id, to.account);
    setBusy(false);
    if ("error" in r) setError(r.error);
  };
  const missing = progress.slots.filter((s) => s.state !== "ready").map((s) => s.label.replace(" · ", " "));
  return (
    <div className="design-limit" role="alert">
      <strong>{limitTitle(account, limit)}</strong>
      {progress.total > 0 && (
        <span className="small">
          Paused at {progress.done} of {progress.total} frames.
          {missing.length > 0 && ` ${missing.join(", ")} ${missing.length === 1 ? "was" : "were"} not started.`}
        </span>
      )}
      {waiting ? (
        <span className="small">Waiting for the reset. Message Claude after it to go on here.</span>
      ) : (
        <div className="design-limit-actions">
          {to && (
            <button type="button" className="btn-primary btn-claude" disabled={busy} onClick={() => void go()}>
              {busy ? "Starting…" : `Continue on ${to.name}`}
            </button>
          )}
          {to && facts && (
            <span className="muted small">
              {[to.name, facts.plan, ...facts.meters.filter((m) => m.label === "5h").map((m) => `5h ${m.left}% left`)].filter(Boolean).join(" · ")}
            </span>
          )}
          <span className="spacer" />
          <button type="button" className="btn" onClick={() => setWaiting(true)}>
            Wait for reset
          </button>
        </div>
      )}
      {to && !waiting && (
        <span className="muted small">
          Starts a new design sub-session on {to.name} with the brief and the frames so far. Claude Design starts a new project in {to.name}'s claude.ai;{" "}
          {account}'s stays where it is.
        </span>
      )}
      {accounts.rows && !to && !waiting && <span className="muted small">No other Claude account here can design. Wait for the reset.</span>}
      {error && <span className="small error-line">{error}</span>}
    </div>
  );
}

export function DesignLive({ child, state, actions }: { child: SessionMeta; state: State; actions: Actions }) {
  const d: DesignState = child.design ?? { rounds: [] };
  const running = child.status === "running";
  const p = designProgress(d, running);
  const account = accountName(state.accounts[hostOf(child)], "claude", accountOf(child));
  const open = () => actions.go({ page: "session", id: child.id });
  const headline = running
    ? p.round
      ? `Revising, round ${p.round + 1}…`
      : d.directions
        ? `Drafting ${d.directions === 1 ? "1 direction" : `${d.directions} directions`}…`
        : "Designing…"
    : d.limit
      ? "Out of usage"
      : child.status === "error"
        ? "Stopped"
        : p.round
          ? `Round ${p.round} ready`
          : "No frames yet";
  return (
    <div className={`connect design-live ${d.limit && !running && !d.continuedIn ? "limited" : ""}`} role="group" aria-label={`Design: ${child.title}`}>
      <div className="design-live-head">
        <EngineIcon engine="claude" size={16} />
        <strong className="design-live-title">{child.title}</strong>
        <span className="design-badge">design</span>
        <span className="muted small">Claude · Opus 5.5 · {account}</span>
        <span className="spacer" />
        {d.url && (
          <a className="small design-out" href={d.url} target="_blank" rel="noopener noreferrer">
            Open in Claude Design ↗
          </a>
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
      {d.continuedIn ? (
        <div className="design-continued small">
          <span>Continued on {accountName(state.accounts[hostOf(child)], "claude", accountOf(state.sessions[d.continuedIn]))} in a new design session.</span>
          <button type="button" className="btn-text btn-small" onClick={() => actions.go({ page: "session", id: d.continuedIn! })}>
            Open it
          </button>
        </div>
      ) : d.limit && !running ? (
        <OutOfUsage child={child} account={account} progress={p} state={state} actions={actions} />
      ) : null}
      {p.total > 0 && (
        <div className="design-steps" aria-hidden="true">
          {Array.from({ length: p.total }, (_, i) => (
            <span key={i} className={i < p.done ? "done" : ""} />
          ))}
        </div>
      )}
      {p.slots.length > 0 && (
        <div className="design-thumbs">
          {p.slots.map((s) => (
            <Thumb key={s.name} child={child} slot={s} actions={actions} />
          ))}
        </div>
      )}
      <div className="design-live-foot">
        <button type="button" className="btn btn-small" onClick={open}>
          {running ? "Review so far" : "Review"}
        </button>
        <button type="button" className="btn-text btn-small" onClick={open}>
          Message Claude
        </button>
        <span className="spacer" />
        {running && p.total > 0 && <span className="muted small">You'll get a card here when all {p.total} are ready</span>}
      </div>
    </div>
  );
}
