import { expect, test } from "bun:test";
import { share, tokens, total } from "./savings";

test("adds the subscriptions up and says what share was saved", () => {
  const sum = total([
    { engine: "claude", account: "default", commands: 2, input: 30_000, output: 6_000, saved: 24_000 },
    { engine: "codex", account: "default", commands: 1, input: 10_000, output: 4_000, saved: 6_000 },
  ]);
  expect(sum).toEqual({ commands: 3, input: 40_000, output: 10_000, saved: 30_000 });
  expect([share(sum), tokens(sum.input)]).toEqual(["75%", "40K"]);
  expect(share(total([]))).toBe("0%");
});
