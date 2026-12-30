import { DEFAULT_ACCOUNT, ENGINES } from "@/entities/engine";
import type { Engine, EngineState } from "@/shared/api";
import { type Row, type SubscriptionSource, subscriptionRows } from "./rows";

export interface AccountLogin {
  host: string;
  hostName: string;
  online: boolean;
  id: string;
  login?: EngineState;
}

export interface AccountRow {
  key: string;
  engine: Engine;
  name: string;
  added: boolean;
  logins: AccountLogin[];
  usage?: Row;
}

export interface EngineAccounts {
  engine: Engine;
  accounts: AccountRow[];
}

export interface MissingEngine {
  engine: Engine;
  hosts: string[];
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function accountGroups(sources: SubscriptionSource[], now: number): { groups: EngineAccounts[]; missing: MissingEngine[] } {
  const usage = new Map(subscriptionRows(sources, now).map((row) => [row.key, row]));
  const groups: EngineAccounts[] = [];
  const missing: MissingEngine[] = [];
  for (const engine of ENGINES) {
    const installed = sources.filter((s) => s.engines?.[engine]?.installed || s.accounts.some((a) => a.engine === engine));
    const without = sources.filter((s) => s.engines?.[engine]?.installed === false);
    if (without.length) missing.push({ engine, hosts: without.map((s) => s.name ?? s.host) });
    if (!installed.length) continue;
    const at = (s: SubscriptionSource, id: string, login?: EngineState): AccountLogin => ({
      host: s.host,
      hostName: s.name ?? s.host,
      online: s.online !== false,
      id,
      login,
    });
    const names = new Map<string, string>();
    for (const s of installed) for (const a of s.accounts) if (a.engine === engine && !names.has(a.name.toLowerCase())) names.set(a.name.toLowerCase(), a.name);
    const usageOf = (name: string | null) =>
      [...usage.values()].find((r) => r.engine === engine && (name === null ? r.account === null : !!r.account && sameName(r.account, name)));
    groups.push({
      engine,
      accounts: [
        {
          key: `${engine}:default`,
          engine,
          name: "Default",
          added: false,
          logins: installed.filter((s) => s.engines?.[engine]?.installed).map((s) => at(s, DEFAULT_ACCOUNT, s.engines?.[engine])),
          usage: usageOf(null),
        },
        ...[...names.values()].map((name) => ({
          key: `${engine}:${name}`,
          engine,
          name,
          added: true,
          logins: installed.flatMap((s) =>
            s.accounts.filter((a) => a.engine === engine && sameName(a.name, name)).map((a) => at(s, a.id, s.engines?.accounts?.[a.id])),
          ),
          usage: usageOf(name),
        })),
      ].filter((account) => account.logins.length > 0),
    });
  }
  return { groups, missing };
}
