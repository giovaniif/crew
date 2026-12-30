import { expect, test } from "bun:test";
import { createTurns } from "./turns";

const notice = { origin: { kind: "task-notification" } };

test("work on a message the user sent starts no second turn", () => {
  const turns = createTurns();
  turns.asked();
  expect([turns.works(), turns.works()]).toEqual([false, false]);
  expect(turns.ends({}, true)).toBe(true);
});

test("work Claude takes up by itself is a turn of its own", () => {
  const turns = createTurns();
  turns.asked();
  turns.works();
  turns.ends({}, true);
  expect([turns.works(), turns.works()]).toEqual([true, false]);
  expect(turns.ends(notice, true)).toBe(true);
  expect(turns.works()).toBe(true);
});

test("a notice handled in silence does not end the turn that waits for an answer", () => {
  const turns = createTurns();
  turns.asked();
  expect(turns.ends(notice, true)).toBe(false);
  expect(turns.works()).toBe(false);
  expect(turns.ends({}, true)).toBe(true);
});

test("a failure or a silent answer always ends the turn", () => {
  const turns = createTurns();
  turns.asked();
  expect(turns.ends(notice, false)).toBe(true);
  turns.asked();
  expect(turns.ends({}, true)).toBe(true);
});
