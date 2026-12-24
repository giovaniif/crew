import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { SubscriptionSource } from "../lib/rows";
import { Subscriptions } from "./Subscriptions";

const at = (ms: number) => Math.floor(ms / 1000);
const source = (loggedIn: boolean): SubscriptionSource => ({
  host: "local",
  usage: { claude: { windows: { five_hour: { utilization: 0.91, resetsAt: at(Date.now() + 3_600_000) } } } },
  accounts: [],
  engines: { claude: { installed: true, loggedIn } },
});

describe("Subscriptions page", () => {
  test("a signed-in account shows its usage", () => {
    const html = renderToStaticMarkup(<Subscriptions sources={[source(true)]} onManage={() => {}} />);
    expect(html).toContain("91% used");
  });

  test("a signed-out default login is not listed: it is not a subscription the user has", () => {
    const html = renderToStaticMarkup(<Subscriptions sources={[source(false)]} onManage={() => {}} />);
    expect(html).not.toContain("Claude · Default");
    expect(html).toContain("No subscriptions connected");
  });

  test("an added account that needs sign-in offers Sign in, not its last usage, as the popover does", () => {
    const work = "acc-work";
    const signedOut = source(false);
    const usage = { accounts: { [work]: signedOut.usage.claude } } as SubscriptionSource["usage"];
    const html = renderToStaticMarkup(
      <Subscriptions
        sources={[
          {
            ...signedOut,
            usage,
            accounts: [{ id: work, engine: "claude", name: "Work" } as SubscriptionSource["accounts"][number]],
            engines: { ...signedOut.engines, accounts: { [work]: { installed: true, loggedIn: false } } },
          },
        ]}
        onManage={() => {}}
      />,
    );
    expect(html).toContain("Needs sign-in");
    expect(html).not.toContain("% used");
    expect(html).toContain("Sign in to see usage");
    expect(html).toContain('aria-label="Sign in — Claude · Work"');
  });

  test("an added account offers Remove; the default login does not", () => {
    const added: SubscriptionSource = {
      host: "local",
      usage: {},
      accounts: [{ id: "acc-work", engine: "claude", name: "Work" } as SubscriptionSource["accounts"][number]],
      engines: { claude: { installed: true, loggedIn: true }, accounts: { "acc-work": { installed: true, loggedIn: true } } },
    };
    const html = renderToStaticMarkup(<Subscriptions sources={[added]} onManage={() => {}} onRemove={() => {}} />);
    expect(html).toContain('aria-label="Remove Claude · Work"');
    expect(html).not.toContain('aria-label="Remove Claude · Default"');
  });

  test("any signed-in login can be signed out, the default one too; a signed-out one cannot", () => {
    const source = (loggedIn: boolean): SubscriptionSource => ({ host: "local", usage: {}, accounts: [], engines: { claude: { installed: true, loggedIn } } });
    const html = (loggedIn: boolean) => renderToStaticMarkup(<Subscriptions sources={[source(loggedIn)]} onManage={() => {}} onSignOut={() => {}} />);
    expect(html(true)).toContain('aria-label="Sign out Claude · Default"');
    expect(html(false)).not.toContain("Sign out");
  });

  const work = (over: Partial<SubscriptionSource>): SubscriptionSource => ({
    host: "local",
    usage: {},
    accounts: [{ id: "acc-work", engine: "claude", name: "Work" } as SubscriptionSource["accounts"][number]],
    engines: { claude: { installed: true, loggedIn: true }, accounts: { "acc-work": { installed: true, loggedIn: true } } },
    ...over,
  });
  const both = (source: SubscriptionSource) =>
    renderToStaticMarkup(<Subscriptions sources={[source]} onManage={() => {}} onSignOut={() => {}} onRemove={() => {}} />);

  test("a signed-in added account can be signed out", () => {
    expect(both(work({}))).toContain('aria-label="Sign out Claude · Work"');
  });

  test("a host that is offline offers neither Sign out nor Remove, which would only fail", () => {
    const html = both(work({ online: false }));
    expect(html).toContain("Claude · Work");
    expect(html).not.toContain("Sign out");
    expect(html).not.toContain("Remove");
  });
});
