import { expect, test } from "bun:test";
import { threadTitle } from "./threadTitle";

const place = (key: string, name = "#eng-alerts") => ({ key, name });

test("show the topic before a long channel name", () => {
  const label = "#eng-notifications-customer-domains · thread · *DNS failure* · retry";
  const message = place("T1/C1/1.1", label);
  expect(threadTitle(message)).toEqual({ subject: "DNS failure · retry", channel: "#eng-notifications-customer-domains" });
  expect(threadTitle(place("T1/D1/", "DM with Ana"))).toEqual({ subject: "DM with Ana", channel: null });
  expect(threadTitle(place("T1/C1/2.2"))).toEqual({ subject: "#eng-alerts", channel: null });
});

test("a thread's topic shows Slack's emoji, not its shortcode", () => {
  const titled = (topic: string) => threadTitle(place("T1/C1/1.1", `#eng-alerts · thread · ${topic}`)).subject;
  expect(titled(":x: Link domain setup failed")).toBe("❌ Link domain setup failed");
  expect(titled(":rotating_light: *Checkout* is down")).toBe("🚨 Checkout is down");
  expect(titled(":our-own: deploy at 10:30:45")).toBe(":our-own: deploy at 10:30:45");
});
