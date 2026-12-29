import { expect, test } from "bun:test";
import { createForeground } from "./foreground";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const bash = (id: string, input = {}) => ({ id, name: "Bash", input });

function setup(after = 30) {
  const moved: string[] = [];
  const foreground = createForeground(async (id) => !!moved.push(id), after);
  return { moved, foreground };
}

test("a command moves to the background once it has run for long enough", async () => {
  const { moved, foreground } = setup();
  foreground.started(bash("a"));
  foreground.free();
  await sleep(10);
  expect(moved).toEqual([]);
  await sleep(40);
  expect(moved).toEqual(["a"]);
  expect(foreground.holds()).toBe(true);
  foreground.settled("a");
  expect(foreground.holds()).toBe(false);
});

test("a command that ends first, or that nobody waits for, stays where it is", async () => {
  const { moved, foreground } = setup();
  foreground.started(bash("quick"));
  foreground.free();
  foreground.completed("quick");
  foreground.started(bash("alone"));
  foreground.started(bash("already", { run_in_background: true }));
  foreground.started({ id: "read", name: "Read" });
  await sleep(50);
  expect(moved).toEqual([]);
});

test("every command in the way moves, and an empty task list means none is left", async () => {
  const { moved, foreground } = setup();
  foreground.started(bash("a"));
  await sleep(20);
  foreground.started(bash("b"));
  foreground.free();
  await sleep(70);
  expect(moved).toEqual(["a", "b"]);
  foreground.live([{ task_id: "t" }]);
  expect(foreground.holds()).toBe(true);
  foreground.live([]);
  expect(foreground.holds()).toBe(false);
});

test("a command Claude could not move is not waited for", async () => {
  const foreground = createForeground(async () => false, 0);
  foreground.started(bash("a"));
  foreground.free();
  await sleep(10);
  expect(foreground.holds()).toBe(false);
});
