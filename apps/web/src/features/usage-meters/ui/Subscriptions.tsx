import { DEFAULT_ACCOUNT, formatReset, noLimitsNote, percentText, resetGroups, resetText, signsOut } from "@/entities/engine";
import type { Engine } from "@/shared/api";
import { ConfirmButton } from "@/shared/ui";
import { accountOn, day, isConnected, type Row, resetWord, type SubscriptionSource, subscriptionRows } from "../lib/rows";
import { useNow } from "../model/useNow";
import { Bar } from "./Bar";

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

type Props = {
  sources: SubscriptionSource[];
  onManage(host?: string): void;
  onSignIn?(host: string, engine: Engine, account: string): void;
  onSignOut?(host: string, engine: Engine, account: string): void;
  onRemove?(host: string, account: string): void;
};

function AccountActions({ row, source, onSignOut, onRemove }: { row: Row; source: SubscriptionSource } & Pick<Props, "onSignOut" | "onRemove">) {
  const id = accountOn(row, source);
  if (!id || source.online === false) return null;
  const added = id !== DEFAULT_ACCOUNT;
  const signedIn = (added ? source.engines?.accounts?.[id] : source.engines?.[row.engine])?.loggedIn === true;
  const where = row.hosts.length > 1 ? ` on ${source.name ?? source.host}` : "";
  return (
    <>
      {onSignOut && signedIn && signsOut(row.engine) && (
        <ConfirmButton
          text={`Sign out${where}`}
          label={`Sign out ${row.name}${where}`}
          title="Ends this login on this host"
          onConfirm={() => onSignOut(source.host, row.engine, id)}
        />
      )}
      {onRemove && added && (
        <ConfirmButton
          text={`Remove${where}`}
          label={`Remove ${row.name}${where}`}
          title="Deletes the account's login on this host"
          onConfirm={() => onRemove(source.host, id)}
        />
      )}
    </>
  );
}

export function Subscriptions({ sources, onManage, onSignIn, onSignOut, onRemove }: Props) {
  const now = useNow();
  const rows = subscriptionRows(sources, now).filter(isConnected);
  const signIn = (row: Row) => {
    const source = row.hosts.find((s) => s.host === row.host);
    const account = source && accountOn(row, source);
    if (onSignIn && account) onSignIn(row.host, row.engine, account);
    else onManage(row.host);
  };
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
            <div className="subscription-remove">
              {r.hosts.map((s) => (
                <AccountActions key={s.host} row={r} source={s} onSignOut={onSignOut} onRemove={onRemove} />
              ))}
            </div>
          </div>
          {r.loggedIn === false ? (
            <p className="muted small">
              Sign in to see usage.{" "}
              <button type="button" className="btn-text usage-link" aria-label={`Sign in — ${r.name}`} onClick={() => signIn(r)}>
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
          <strong>No subscriptions connected</strong>
          <p className="muted">Log in to one, and its plan limits show here.</p>
        </div>
      )}
      <p className="muted small subscription-note">One limit per account, shared across its hosts. {noLimitsNote()}</p>
      <button type="button" className="btn-text" onClick={() => onManage()}>
        Add or manage subscriptions →
      </button>
    </div>
  );
}
