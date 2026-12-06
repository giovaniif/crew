import { expect, test } from "bun:test";
import { accountLabel, briefSummary } from "./DesignCard";

test("the card sums the brief up in one line", () => {
  expect(briefSummary({ brief: "x", screens: ["Overview"], sizes: ["desktop", "iphone"], directions: 3, files: [] })).toBe("Overview · Desktop and iPhone · 3 directions");
  expect(briefSummary({ brief: "x", screens: ["a", "b"], sizes: ["iphone"], directions: 1, files: [] })).toBe("2 screens · iPhone · 1 direction");
});

test("an account says what is left, or that it cannot design", () => {
  expect(accountLabel({ account: "w", name: "Work", available: true, used: 0.38 })).toBe("Work · 62% left");
  expect(accountLabel({ account: "o", name: "Old", available: false, used: 0.1 })).toBe("Old · can't design");
  expect(accountLabel({ account: "d", name: "Default", available: null, used: null })).toBe("Default");
});
