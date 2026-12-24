import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { AnchoredPopover } from "./AnchoredPopover";
import { Icon } from "./App";
import { DEFAULT_ACCOUNT } from "./accounts";
import { EngineIcon } from "./EngineIcon";
import { ENGINE_NAME, ENGINES } from "./engines";
import type { Engine, EngineStates } from "./protocol";
import {
  formatReset,
  type Meter,
  metersFor,
  noLimitsNote,
  percentText,
  type ResetGroup,
  reportsLimits,
  resetGroups,
  resetText,
  stripGroups,
  type UsageSource,
} from "./usage";

const REFRESH = "M19.8 12a7.8 7.8 0 1 1-2.4-5.7M19.8 3.9v4.8H15";
const LIMIT_ENGINES = ENGINES.filter(reportsLimits);
const timeOfDay = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const day = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

function HeldResets({ row, now }: { row: Row; now: number }) {
  const { groups } = resetGroups(row.engine, row.usage, now);
  if (!groups.length) return null;
  const kinds = groups.map((g) => `${g.count} ${resetWord(g.name)}${g.count === 1 ? "" : "s"}`).join(" · ");
  const first = groups
    .map((g) => g.expiresAt)
    .filter((x): x is number => x != null)
    .sort((a, b) => a - b)[0];
  const count = groups.reduce((n, g) => n + g.count, 0);
  const expiry = first == null ? "" : `${count === 1 ? "Expires" : "First expires"} ${day.format(first)} · ${formatReset(first, now).replace(/^resets /, "")}`;
  return (
    <div className="usage-full-resets">
      <span>{kinds} available</span>
      {expiry && <span className="muted">{expiry}</span>}
    </div>
  );
}

const resetWord = (name: string) => (name === "Full reset" || name === "Partial reset" ? name.toLowerCase() : name);

function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}
export const Bar = ({ meter }: { meter: Meter }) => (
  <div
    className="bar-track"
    role="progressbar"
    aria-label={`${meter.label} used`}
    aria-valuenow={Math.round(meter.percent)}
    aria-valuemin={0}
    aria-valuemax={100}
  >
    <div className={`bar-fill level-${meter.level}`} style={{ width: `${meter.percent}%` }} />
  </div>
);

export type SubscriptionSource = UsageSource & { name?: string; engines?: EngineStates; online?: boolean };
export type UsageAccount = { host: string; engine: Engine; account: string };

export function subscriptionRows(sources: SubscriptionSource[], now: number) {
  const groups = stripGroups(sources, [...LIMIT_ENGINES]);
  for (const source of sources)
    for (const engine of LIMIT_ENGINES) {
      if (source.engines?.[engine]?.installed && !groups.some((g) => g.engine === engine && g.account === null))
        groups.push({ engine, account: null, host: source.host, usage: {}, reported: false });
    }
  return groups.map((g) => {
    const available = sources.filter((s) =>
      g.account === null
        ? !!s.engines?.[g.engine]?.installed || !!(s.usage as Record<string, unknown>)[g.engine]
        : s.accounts.some((a) => a.engine === g.engine && a.name.toLowerCase() === g.account!.toLowerCase()),
    );
    const reportSource = sources.find((s) => s.host === g.host);
    const account =
      g.account === null ? undefined : reportSource?.accounts.find((a) => a.engine === g.engine && a.name.toLowerCase() === g.account!.toLowerCase());
    const login = account ? reportSource?.engines?.accounts?.[account.id] : reportSource?.engines?.[g.engine];
    return {
      ...g,
      key: `${g.engine}:${g.account ?? "default"}`,
      name: `${ENGINE_NAME[g.engine]} · ${g.account ?? "Default"}`,
      loggedIn: login?.loggedIn,
      identity: login?.account || (login?.loggedIn === false ? "Needs sign-in" : ""),
      hosts: available,
      meters: metersFor(g.engine, g.usage, now),
    };
  });
}

export function chipMeter(row: Row): Meter | undefined {
  if (row.loggedIn === false) return undefined;
  return [...row.meters].sort((a, b) => b.percent - a.percent)[0];
}

type Row = ReturnType<typeof subscriptionRows>[number];
export type ResetAnswer = { outcome?: string; error?: string };

function outcomeText(outcome: string | undefined): string {
  switch (outcome) {
    case "already_used":
      return "This reset was already used.";
    case "not_limited":
      return "This reset can be used only once you reach a limit it refills.";
    case "cooldown":
      return "A reset was used a moment ago. Try again in a minute.";
    case "nothingToReset":
      return "Nothing to refill yet.";
    case "noCredit":
      return "No resets left.";
    default:
      return "This reset can’t be used right now. Nothing was spent.";
  }
}

const shortWhen = (at: number | null, now: number) =>
  at == null ? "" : new Date(at).toDateString() === new Date(now).toDateString() ? timeOfDay.format(at) : day.format(at);

function target(row: Row, sources: SubscriptionSource[]) {
  const host = sources.find((s) => s.host === row.host && s.online !== false) ?? row.hosts.find((s) => s.online !== false);
  const account =
    row.account == null ? DEFAULT_ACCOUNT : host?.accounts.find((a) => a.engine === row.engine && a.name.toLowerCase() === row.account!.toLowerCase())?.id;
  return host && account ? { host: host.host, account } : null;
}

export function UsageBar({
  sources,
  selected,
  onManageAccounts,
  onManage,
  onRefresh,
  onReset,
  hostStatus,
}: {
  sources: SubscriptionSource[];
  selected?: UsageAccount;
  hostStatus?: ReactNode[];
  onManageAccounts(): void;
  onManage(host: string): void;
  onRefresh(host: string, engine: Engine, account: string): Promise<{ error?: string }>;
  onReset(host: string, engine: Engine, account: string, id: string | null): Promise<ResetAnswer>;
}) {
  const now = useNow();
  const rows = subscriptionRows(sources, now);
  const [open, setOpen] = useState<string>();
  const chips = useRef(new Map<string, HTMLButtonElement>());
  const anchor = useRef<HTMLButtonElement | null>(null);
  if (!rows.length && !hostStatus?.length) return null;
  const resets = new Map(rows.map((r) => [r.key, r.loggedIn === false ? { groups: [], spent: 0 } : resetGroups(r.engine, r.usage, now)]));
  const soonest = [...resets.values()]
    .flatMap((r) => r.groups)
    .filter((g) => g.expiresAt != null)
    .sort((a, b) => a.expiresAt! - b.expiresAt!)[0];
  const selectedName = selected && sources.find((s) => s.host === selected.host)?.accounts.find((a) => a.id === selected.account)?.name;
  const isSelected = (r: Row) =>
    !!selected && r.engine === selected.engine && (r.account ?? "Default").toLowerCase() === (selectedName ?? "Default").toLowerCase();
  const row = rows.find((r) => r.key === open);
  anchor.current = open ? (chips.current.get(open) ?? null) : null;
  return (
    <footer className="usage-bar" aria-label="Plan usage and host status">
      <div className="usage-accounts">
        {rows.map((r) => {
          const top = chipMeter(r);
          const held = resets.get(r.key)!.groups;
          const count = held.reduce((n, g) => n + g.count, 0);
          const dot = held.some((g) => g === soonest);
          const [first, second] = r.loggedIn === false ? [] : r.meters;
          return (
            <button
              type="button"
              key={r.key}
              ref={(el) => {
                if (el) chips.current.set(r.key, el);
                else chips.current.delete(r.key);
              }}
              className="usage-chip"
              aria-label={`${r.name} usage`}
              aria-haspopup="dialog"
              aria-expanded={open === r.key}
              aria-current={isSelected(r) || undefined}
              title={
                r.loggedIn === false
                  ? undefined
                  : r.meters.map((m) => `${m.label}: ${percentText(m.percent)} · ${resetText(m.resetsAt, now)}`).join("\n") || undefined
              }
              onClick={() => setOpen(open === r.key ? undefined : r.key)}
            >
              <EngineIcon engine={r.engine} size={12} />
              <span className="usage-chip-name">
                {ENGINE_NAME[r.engine]} {r.account ?? "Default"}
              </span>
              {first && (
                <span className="usage-chip-meters" aria-hidden="true">
                  <span>
                    <span className={`level-${first.level}`} style={{ width: `${first.percent}%` }} />
                  </span>
                  {second && (
                    <span>
                      <span className={`level-${second.level}`} style={{ width: `${second.percent}%` }} />
                    </span>
                  )}
                </span>
              )}
              <span className={`usage-chip-percent level-${top?.level ?? "ok"}`}>
                {r.loggedIn === false ? "Sign in" : top ? percentText(top.percent) : "–"}
              </span>
              {count > 0 && (
                <span className="usage-chip-resets" aria-label={`${count} ${count === 1 ? "reset" : "resets"}`}>
                  ↻ {count}
                  {dot && <span className="usage-dot" aria-hidden="true" />}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {!!hostStatus?.length && (
        <div className="usage-hosts" aria-label="Host status">
          {hostStatus}
        </div>
      )}
      {row && (
        <UsageCard
          key={row.key}
          row={row}
          anchor={anchor}
          now={now}
          resets={resets.get(row.key)!}
          soonest={soonest}
          where={target(row, sources)}
          onClose={() => setOpen(undefined)}
          onManage={() => {
            setOpen(undefined);
            onManage(row.host);
          }}
          onManageAccounts={() => {
            setOpen(undefined);
            onManageAccounts();
          }}
          onRefresh={onRefresh}
          onReset={onReset}
        />
      )}
    </footer>
  );
}

function UsageCard({
  row,
  anchor,
  now,
  resets,
  soonest,
  where,
  onClose,
  onManage,
  onManageAccounts,
  onRefresh,
  onReset,
}: {
  row: Row;
  anchor: RefObject<HTMLButtonElement | null>;
  now: number;
  resets: ReturnType<typeof resetGroups>;
  soonest?: ResetGroup;
  where: { host: string; account: string } | null;
  onClose(): void;
  onManage(): void;
  onManageAccounts(): void;
  onRefresh(host: string, engine: Engine, account: string): Promise<{ error?: string }>;
  onReset(host: string, engine: Engine, account: string, id: string | null): Promise<ResetAnswer>;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const [failure, setFailure] = useState("");
  const [confirm, setConfirm] = useState<string>();
  const [spending, setSpending] = useState(false);
  const [done, setDone] = useState<string>();
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(undefined), 3000);
    return () => clearTimeout(t);
  }, [done]);
  const signedOut = row.loggedIn === false;
  const refresh = async () => {
    if (!where || refreshing) return;
    setRefreshing(true);
    setFailure("");
    const r = await onRefresh(where.host, row.engine, where.account);
    setFailure(r.error ? `Couldn’t refresh: ${r.error}` : "");
    setRefreshing(false);
  };
  const spend = async (g: ResetGroup) => {
    if (!where || spending) return;
    setSpending(true);
    setFailure("");
    const r = await onReset(where.host, row.engine, where.account, g.id);
    setSpending(false);
    setConfirm(undefined);
    if (r.error) setFailure(`Couldn’t use the reset: ${r.error}`);
    else if (r.outcome === "reset" || r.outcome === "alreadyRedeemed") setDone(g.key);
    else setFailure(outcomeText(r.outcome));
  };
  return (
    <AnchoredPopover anchor={anchor} label={row.name} variant="usage-popover" onClose={onClose} onEscape={confirm ? () => setConfirm(undefined) : undefined}>
      <div className="usage-card-head">
        <EngineIcon engine={row.engine} size={16} />
        <strong>{row.name}</strong>
        {row.identity && !signedOut && <span className="muted usage-card-who">{row.identity}</span>}
        <span className="spacer" />
        <button
          type="button"
          className="btn-icon"
          aria-label="Refresh usage"
          title="Refresh usage"
          disabled={!where || signedOut || refreshing}
          onClick={refresh}
        >
          <span className={refreshing ? "usage-refreshing" : undefined}>
            <Icon d={REFRESH} size={14} width={2.4} />
          </span>
        </button>
      </div>
      {failure && (
        <p className="usage-card-error" role="alert">
          {failure}
        </p>
      )}
      {signedOut ? (
        <div className="usage-card-note">
          <span>Sign in to see usage.</span>
          <button type="button" className="btn-text usage-link" onClick={onManage}>
            Sign in
          </button>
        </div>
      ) : row.meters.length ? (
        <div className="usage-card-limits" aria-busy={refreshing}>
          {row.meters.map((m) => (
            <div key={m.key} className={`usage-card-limit level-${m.level}`}>
              <span className="usage-card-label" title={resetText(m.resetsAt, now)}>
                {m.label}
              </span>
              <Bar meter={m} />
              <span className="usage-percent">{percentText(m.percent)}</span>
              <span className="muted usage-reset">{shortWhen(m.resetsAt, now)}</span>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted usage-card-note">{row.engine === "opencode" ? "No OpenCode Go limits reported yet." : "No limits reported yet."}</p>
      )}
      {(resets.groups.length > 0 || done) && (
        <div className="usage-card-resets">
          {done && (
            <p className="usage-card-done" role="status">
              Reset used · limits refilled
            </p>
          )}
          {resets.groups.map((g) => {
            const label = `${g.name}${g.count > 1 ? ` ×${g.count}` : ""}`;
            const until = g.expiresAt == null ? "" : `use by ${day.format(g.expiresAt)}`;
            if (confirm === g.key) {
              const drops = row.meters.filter((m) => g.clears.includes(m.key)).map((m) => `${m.label} ${percentText(m.percent)} → 0`);
              const which = g.expiresAt == null ? "" : g.count > 1 ? `spends the one ending ${day.format(g.expiresAt)}` : `use by ${day.format(g.expiresAt)}`;
              return (
                <div key={g.key} className="usage-card-confirm" role="group" aria-label={`Use a ${resetWord(g.name)}`}>
                  <span>
                    Use a {resetWord(g.name)} on {row.name}?
                  </span>
                  <span className="muted">{[...drops, which].filter(Boolean).join(" · ")}</span>
                  <div className="usage-card-actions">
                    <button type="button" className="btn-quiet" disabled={spending} onClick={() => setConfirm(undefined)}>
                      Cancel
                    </button>
                    <button type="button" className="btn-primary" disabled={spending} onClick={() => spend(g)}>
                      {spending ? "Using…" : "Use reset"}
                    </button>
                  </div>
                </div>
              );
            }
            return (
              <div key={g.key} className="usage-card-reset">
                <span aria-hidden="true">↻</span>
                <span className="usage-card-reset-name">{label}</span>
                {until && <span className="muted">· {until}</span>}
                {g === soonest && <span className="usage-dot" title="Expires first" />}
                <span className="spacer" />
                <button
                  type="button"
                  className="btn-quiet usage-card-use"
                  aria-label={`Use ${resetWord(g.name)}`}
                  disabled={!where || !!confirm || spending}
                  onClick={() => {
                    setFailure("");
                    setConfirm(g.key);
                  }}
                >
                  Use
                </button>
              </div>
            );
          })}
        </div>
      )}
      <div className="usage-card-foot">
        <span className="muted">{resets.spent ? `${resets.spent} used` : ""}</span>
        <button type="button" className="btn-text usage-link" onClick={onManageAccounts}>
          Manage accounts
        </button>
      </div>
    </AnchoredPopover>
  );
}

export function Subscriptions({ sources, onManage }: { sources: SubscriptionSource[]; onManage(host?: string): void }) {
  const now = useNow();
  const rows = subscriptionRows(sources, now);
  return (
    <div className="subscriptions">
      <div className="subscription-columns muted small" aria-hidden="true">
        <span>Account</span>
        <span>Reported limits</span>
      </div>
      {rows.map((r) => (
        <section className="subscription-row" key={r.key} aria-label={r.name}>
          <div className="subscription-identity">
            <strong>{r.name}</strong>
            {r.identity && <p className="muted small">{r.identity}</p>}
            <div className="subscription-hosts">
              {r.hosts.map((s) => (
                <span key={s.host} className="account-host-badge">
                  {s.name ?? s.host}
                </span>
              ))}
            </div>
          </div>
          {r.loggedIn === false ? (
            <p className="muted small">
              Sign in to see usage.{" "}
              <button type="button" className="btn-text usage-link" aria-label={`Sign in — ${r.name}`} onClick={() => onManage(r.host)}>
                Sign in
              </button>
            </p>
          ) : r.meters.length ? (
            <div className="subscription-meters">
              {r.meters.map((m) => (
                <div key={m.key} className={`subscription-meter level-${m.level}`}>
                  <span className="muted small">{m.label}</span>
                  <strong className="usage-percent">{percentText(m.percent)} used</strong>
                  <Bar meter={m} />
                  <span className="muted small usage-reset">{resetText(m.resetsAt, now)}</span>
                </div>
              ))}
              <HeldResets row={r} now={now} />
            </div>
          ) : (
            <p className="muted small">No limits reported yet</p>
          )}
        </section>
      ))}
      {!rows.length && (
        <div className="focused-empty">
          <strong>No subscription limits reported yet</strong>
          <p className="muted">Usage appears here when an account reports its plan limits.</p>
        </div>
      )}
      <p className="muted small subscription-note">One limit per account, shared across its hosts. {noLimitsNote()}</p>
      <button type="button" className="btn-text" onClick={() => onManage()}>
        Manage engine logins →
      </button>
    </div>
  );
}
