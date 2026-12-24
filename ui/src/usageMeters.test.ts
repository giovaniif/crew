import { describe, expect, test } from "bun:test";
import { chipMeter, isConnected, subscriptionRows, type SubscriptionSource } from "./UsageMeters";

const NOW = 1_800_000_000_000;
const at = (ms: number) => Math.floor(ms / 1000);
const claude = (five: number) => ({
  windows: {
    five_hour: { utilization: five, resetsAt: at(NOW + 3_600_000) },
    seven_day: { utilization: 0.17, resetsAt: at(NOW + 3 * 86_400_000) },
  },
});
const source = (loggedIn: boolean | null, usage = claude(0.47)): SubscriptionSource => ({
  host: "local",
  usage: { claude: usage },
  accounts: [],
  engines: {
    claude: { installed: true, loggedIn },
    codex: { installed: true, loggedIn },
  },
});

// Each account's chip in the usage bar shows its fullest window.
const chip = (rows: ReturnType<typeof subscriptionRows>, account: string | null = null) => chipMeter(rows.find((r) => r.engine === "claude" && r.account === account)!);

describe("chipMeter", () => {
  test("shows the fullest meter of a signed-in account", () => {
    expect(chip(subscriptionRows([source(true)], NOW))?.percent).toBe(47);
  });

  test("leaves out an account that needs sign-in, as its card does", () => {
    // Meters outlive a lost sign-in; the card hides them ("Sign in to see usage"),
    // so the chip must not show their percent either.
    expect(chip(subscriptionRows([source(false)], NOW))).toBeUndefined();
  });

  test("a login state not read yet still shows the last report", () => {
    expect(chip(subscriptionRows([source(null)], NOW))?.percent).toBe(47);
  });

  test("an added account's chip reads its own report, not Default's", () => {
    const work: SubscriptionSource = {
      host: "local",
      usage: { claude: claude(0.2), accounts: { acct_work: claude(0.91) } },
      accounts: [{ id: "acct_work", engine: "claude", name: "TEST-Work" }],
      engines: { claude: { installed: true, loggedIn: true }, accounts: { acct_work: { installed: true, loggedIn: true } } },
    };
    const rows = subscriptionRows([work], NOW);
    expect(chip(rows)?.percent).toBe(20);
    expect(chip(rows, "TEST-Work")?.percent).toBe(91);
  });
});

describe("isConnected", () => {
  const shown = (s: SubscriptionSource) => subscriptionRows([s], NOW).filter(isConnected).map((r) => r.name);

  test("leaves out harnesses nobody signed in to", () => {
    const only: SubscriptionSource = { ...source(true), engines: { claude: { installed: true, loggedIn: true }, codex: { installed: true, loggedIn: false } } };
    expect(shown(only)).toEqual(["Claude · Default"]);
    expect(shown(source(false))).toEqual([]);
  });

  test("keeps a login not read yet, and an added account that needs sign-in", () => {
    expect(shown(source(null))).toContain("Claude · Default");
    const added: SubscriptionSource = {
      ...source(true),
      accounts: [{ id: "acct_work", engine: "claude", name: "Work" }] as SubscriptionSource["accounts"],
      usage: { claude: claude(0.47), accounts: { acct_work: claude(0.2) } } as SubscriptionSource["usage"],
      engines: { claude: { installed: true, loggedIn: true }, accounts: { acct_work: { installed: true, loggedIn: false } } },
    };
    expect(shown(added)).toContain("Claude · Work");
  });
});
