import {
  addsProviders,
  ENGINE_INSTALL,
  ENGINE_LABEL,
  EngineIcon,
  formatReset,
  noLimitsNote,
  percentText,
  resetGroups,
  resetText,
  signsOut,
} from "@/entities/engine";
import { stateText } from "@/entities/host";
import type { Engine } from "@/shared/api";
import { capitalize } from "@/shared/lib";
import { CopyButton, Group, HeaderMenu, Icon, MenuAction, Row as PageRow, PLUS } from "@/shared/ui";
import { type AccountLogin, type AccountRow, accountGroups } from "../lib/accounts";
import { day, type Row, resetWord, type SubscriptionSource } from "../lib/rows";
import { useNow } from "../model/useNow";
import { Bar } from "./Bar";

type Props = {
  sources: SubscriptionSource[];
  onSignIn(host: string, engine: Engine, account: string): void;
  onAdd(engine: Engine): void;
  onSignOut(host: string, engine: Engine, account: string): void;
  onRemove(host: string, account: string): void;
};

export function Accounts({ sources, onSignIn, onSignOut, onAdd, onRemove }: Props) {
  const now = useNow();
  const { groups, missing } = accountGroups(sources, now);
  const manyHosts = sources.length > 1;
  return (
    <>
      {groups.map(({ engine, accounts }) => (
        <Group
          key={engine}
          title={
            <>
              <EngineIcon engine={engine} size={15} />
              {ENGINE_LABEL[engine]}
            </>
          }
          action={
            <button type="button" className="btn-text" aria-label={`Add ${ENGINE_LABEL[engine]} account`} onClick={() => onAdd(engine)}>
              <Icon d={PLUS} size={12} />
              Add account
            </button>
          }
        >
          {accounts.map((account) => (
            <AccountEntry key={account.key} account={account} manyHosts={manyHosts} now={now} onSignIn={onSignIn} onSignOut={onSignOut} onRemove={onRemove} />
          ))}
        </Group>
      ))}
      {!groups.length && !missing.length && <p className="page-empty">Checking which engines are installed…</p>}
      {missing.length > 0 && (
        <Group title="Not installed" hint="Install one on a host and it shows up here to sign in.">
          {missing.map(({ engine, hosts }) => (
            <PageRow
              key={engine}
              icon={<EngineIcon engine={engine} size={15} />}
              title={ENGINE_LABEL[engine]}
              detail={manyHosts ? `Missing on ${hosts.join(", ")}` : undefined}
            >
              <code className="page-code">{ENGINE_INSTALL[engine]}</code>
              <CopyButton text={ENGINE_INSTALL[engine]} label={`Copy the ${ENGINE_LABEL[engine]} install command`} />
            </PageRow>
          ))}
        </Group>
      )}
      <p className="page-note">Limits are per account and shared by every host that uses it. {noLimitsNote()}</p>
    </>
  );
}

const sentence = (text: string) => (text.includes("@") ? text : capitalize(text));
const signedOut = (login: AccountLogin) => login.login?.loggedIn === false;

function identityOf(account: AccountRow) {
  const ready = account.logins.find((l) => l.login?.loggedIn === true)?.login;
  if (ready) return ready.account || stateText(ready);
  if (account.logins.every(signedOut)) return "Needs sign-in";
  const first = account.logins[0]?.login;
  return first ? stateText(first) : "Checking…";
}

function AccountEntry({
  account,
  manyHosts,
  now,
  onSignIn,
  onSignOut,
  onRemove,
}: {
  account: AccountRow;
  manyHosts: boolean;
  now: number;
} & Pick<Props, "onSignIn" | "onSignOut" | "onRemove">) {
  const { engine, name, logins, usage } = account;
  const label = `${ENGINE_LABEL[engine]} ${name}`;
  const out = logins.filter((l) => l.online && (signedOut(l) || (l.login?.installed && l.login.loggedIn !== true)));
  const providers = addsProviders(engine) ? logins.filter((l) => l.online && l.login?.loggedIn === true) : [];
  const reachable = logins.filter((l) => l.online);
  const leavable = signsOut(engine) ? reachable.filter((l) => l.login?.loggedIn === true) : [];
  const removable = account.added ? reachable : [];
  const everywhereOut = logins.every(signedOut);
  const on = (l: AccountLogin) => (logins.length > 1 ? ` on ${l.hostName}` : "");
  return (
    <PageRow
      label={label}
      title={name}
      detail={
        <>
          <span className={everywhereOut ? "warn" : undefined}>{sentence(identityOf(account))}</span>
          {manyHosts && <span> · {logins.map((l) => l.hostName).join(", ")}</span>}
        </>
      }
      below={!everywhereOut && usage ? <Usage row={usage} now={now} /> : undefined}
    >
      {out.map((l) => (
        <button key={l.host} type="button" className="btn" aria-label={`Sign in to ${label}${on(l)}`} onClick={() => onSignIn(l.host, engine, l.id)}>
          Sign in{on(l)}
        </button>
      ))}
      {providers.map((l) => (
        <button key={l.host} type="button" className="btn" aria-label={`Add provider to ${label}${on(l)}`} onClick={() => onSignIn(l.host, engine, l.id)}>
          Add provider{on(l)}
        </button>
      ))}
      {leavable.length + removable.length > 0 && (
        <HeaderMenu label={`More for ${label}`}>
          {(close) => (
            <>
              {leavable.map((l) => (
                <MenuAction
                  key={`out/${l.host}`}
                  confirm="Click again to sign out"
                  title={`Ends this login on ${l.hostName}`}
                  onPick={() => {
                    onSignOut(l.host, engine, l.id);
                    close();
                  }}
                >
                  {`Sign out${on(l)}`}
                </MenuAction>
              ))}
              {removable.map((l) => (
                <MenuAction
                  key={`remove/${l.host}`}
                  confirm="Click again to remove"
                  title={`Deletes this login from ${l.hostName}`}
                  onPick={() => {
                    onRemove(l.host, l.id);
                    close();
                  }}
                >
                  {`Remove${on(l) || " account"}`}
                </MenuAction>
              ))}
            </>
          )}
        </HeaderMenu>
      )}
    </PageRow>
  );
}

function Usage({ row, now }: { row: Row; now: number }) {
  if (!row.meters.length) return null;
  return (
    <>
      <div className="usage-meters">
        {row.meters.map((m) => (
          <div key={m.key} className={`usage-meter level-${m.level}`} title={resetText(m.resetsAt, now)}>
            <span className="usage-meter-name">{m.label}</span>
            <Bar meter={m} />
            <span className="usage-meter-value">{percentText(m.percent)} used</span>
            <span className="usage-meter-reset muted">{resetText(m.resetsAt, now)}</span>
          </div>
        ))}
      </div>
      <HeldResets row={row} now={now} />
    </>
  );
}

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
