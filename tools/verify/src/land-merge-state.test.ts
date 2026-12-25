import { expect, test } from "bun:test";
import { mergeStateLands } from "./land";

const verified = { requiredChecksFromGitHub: true, behindBy: 0 };
const reviewOnly = { mergeStateStatus: "BLOCKED", mergeable: "MERGEABLE", reviewDecision: "REVIEW_REQUIRED" };

test("a clean PR lands", () => {
  expect(mergeStateLands({ mergeStateStatus: "CLEAN", mergeable: "MERGEABLE" }, { requiredChecksFromGitHub: false, behindBy: null })).toBe(true);
});

test("a PR blocked only by the missing review lands, since the gate merges as an admin", () => {
  expect(mergeStateLands(reviewOnly, verified)).toBe(true);
});

test("a review-blocked PR holds when the required checks came from a fallback list", () => {
  expect(mergeStateLands(reviewOnly, { requiredChecksFromGitHub: false, behindBy: 0 })).toBe(false);
});

test("a review-blocked PR holds when it is behind its base or that is unknown", () => {
  expect(mergeStateLands(reviewOnly, { requiredChecksFromGitHub: true, behindBy: 2 })).toBe(false);
  expect(mergeStateLands(reviewOnly, { requiredChecksFromGitHub: true, behindBy: null })).toBe(false);
});

test("anything else holds the gate", () => {
  expect(mergeStateLands({ ...reviewOnly, reviewDecision: "CHANGES_REQUESTED" }, verified)).toBe(false);
  expect(mergeStateLands({ ...reviewOnly, reviewDecision: "APPROVED" }, verified)).toBe(false);
  expect(mergeStateLands({ ...reviewOnly, mergeable: "CONFLICTING" }, verified)).toBe(false);
  expect(mergeStateLands({ ...reviewOnly, mergeStateStatus: "BEHIND" }, verified)).toBe(false);
  expect(mergeStateLands({ mergeStateStatus: "DIRTY", mergeable: "CONFLICTING" }, verified)).toBe(false);
});
