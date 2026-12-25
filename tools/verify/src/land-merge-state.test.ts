import { expect, test } from "bun:test";
import { mergeStateLands } from "./land";

test("a clean PR lands", () => {
  expect(mergeStateLands({ mergeStateStatus: "CLEAN", mergeable: "MERGEABLE" })).toBe(true);
});

test("a PR blocked only by the missing review lands, since the gate merges as an admin", () => {
  expect(mergeStateLands({ mergeStateStatus: "BLOCKED", mergeable: "MERGEABLE", reviewDecision: "REVIEW_REQUIRED" })).toBe(true);
});

test("anything else holds the gate", () => {
  expect(mergeStateLands({ mergeStateStatus: "BLOCKED", mergeable: "MERGEABLE", reviewDecision: "CHANGES_REQUESTED" })).toBe(false);
  expect(mergeStateLands({ mergeStateStatus: "BLOCKED", mergeable: "MERGEABLE", reviewDecision: "APPROVED" })).toBe(false);
  expect(mergeStateLands({ mergeStateStatus: "BLOCKED", mergeable: "CONFLICTING", reviewDecision: "REVIEW_REQUIRED" })).toBe(false);
  expect(mergeStateLands({ mergeStateStatus: "BEHIND", mergeable: "MERGEABLE", reviewDecision: "REVIEW_REQUIRED" })).toBe(false);
  expect(mergeStateLands({ mergeStateStatus: "DIRTY", mergeable: "CONFLICTING" })).toBe(false);
});
