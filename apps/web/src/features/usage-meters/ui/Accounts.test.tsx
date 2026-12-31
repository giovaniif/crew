import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { accountGroups } from "../lib/accounts";
import type { SubscriptionSource } from "../lib/rows";
import { Accounts } from "./Accounts";

const at = (ms: number) => Math.floor(ms / 1000);
const source = (loggedIn: boolean): SubscriptionSource => ({
  host: "local",
  usage: { claude: { windows: { five_hour: { utilization: 0.91, resetsAt: at(Date.now() + 3_600_000) } } } },
  accounts: [],
  engines: { claude: { installed: true, loggedIn } },
});
const work = (host: string, name: string, id: string): SubscriptionSource => ({
  host,
  name: host,
  usage: {},
  accounts: [{ id, engine: "claude", name } as SubscriptionSource["accounts"][number]],
  engines: { claude: { installed: true, loggedIn: true }, codex: { installed: false }, accounts: { [id]: { installed: true, loggedIn: true } } },
});
const render = (sources: SubscriptionSource[]) =>
  renderToStaticMarkup(<Accounts sources={sources} onSignIn={() => {}} onSignOut={() => {}} onAdd={() => {}} onRemove={() => {}} />);

describe("Accounts settings", () => {
  test("a signed-in account shows its usage", () => {
    expect(render([source(true)])).toContain("91% used");
  });

  test("an account that needs sign-in offers Sign in, not its last usage, as the popover does", () => {
    const html = render([source(false)]);
    expect(html).toContain("Needs sign-in");
    expect(html).not.toContain("% used");
    expect(html).toContain('aria-label="Sign in to Claude Code Default"');
  });

  test("a login that is signed in can be signed out, the default one too; a signed-out default has nothing to leave", () => {
    expect(render([source(true)])).toContain('aria-label="More for Claude Code Default"');
    expect(render([source(false)])).not.toContain('aria-label="More for Claude Code Default"');
  });

  test("an added account keeps its menu when signed out, so it can be removed", () => {
    const added = work("local", "Work", "acc-work");
    const out = { ...added, engines: { ...added.engines, accounts: { "acc-work": { installed: true, loggedIn: false } } } };
    expect(render([out])).toContain('aria-label="More for Claude Code Work"');
  });

  test("a host that is offline offers neither Sign out nor Remove, which would only fail", () => {
    const html = render([{ ...work("local", "Work", "acc-work"), online: false }]);
    expect(html).toContain('aria-label="Claude Code Work"');
    expect(html).not.toContain("More for");
  });

  test("an account with the same name on two hosts is one row that knows both logins", () => {
    const { groups, missing } = accountGroups([work("mac", "Work", "a"), work("box", "work", "b")], Date.now());
    expect(groups).toHaveLength(1);
    expect(groups[0].accounts.map((a) => [a.name, a.added, a.logins.map((l) => `${l.host}/${l.id}`)])).toEqual([
      ["Default", false, ["mac/default", "box/default"]],
      ["Work", true, ["mac/a", "box/b"]],
    ]);
    expect(missing).toEqual([{ engine: "codex", hosts: ["mac", "box"] }]);
  });
});
