import { afterEach, beforeEach, expect, jest, test } from "bun:test";
import { AWAY_AFTER_MS, watchAway } from "./useAway";

beforeEach(() => void jest.useFakeTimers());
afterEach(() => void jest.useRealTimers());

function page() {
  const listeners = new Set<() => void>();
  const fake = {
    visibilityState: "visible" as DocumentVisibilityState,
    addEventListener: (_: string, run: any) => void listeners.add(run),
    removeEventListener: (_: string, run: any) => void listeners.delete(run),
  };
  const turn = (state: DocumentVisibilityState) => {
    fake.visibilityState = state;
    for (const run of listeners) run();
  };
  return { fake: fake as unknown as Document, turn };
}

test("a page that is still opening its connection says nothing, one that stays cut off does", () => {
  let away = false;
  const stop = watchAway(false, page().fake, (next) => (away = next));
  jest.advanceTimersByTime(AWAY_AFTER_MS - 1);
  expect(away).toBe(false);
  jest.advanceTimersByTime(1);
  expect(away).toBe(true);
  stop();
});

test("a connection that comes back in time is never reported", () => {
  const said: boolean[] = [];
  const { fake } = page();
  const stop = watchAway(false, fake, (next) => said.push(next));
  jest.advanceTimersByTime(AWAY_AFTER_MS / 2);
  stop();
  watchAway(true, fake, (next) => said.push(next));
  jest.advanceTimersByTime(AWAY_AFTER_MS * 2);
  expect(said).not.toContain(true);
});

test("coming back to a page whose socket died in the background starts the wait again", () => {
  let away = false;
  const { fake, turn } = page();
  turn("hidden");
  watchAway(false, fake, (next) => (away = next));
  jest.advanceTimersByTime(AWAY_AFTER_MS * 10);
  expect(away).toBe(false);
  turn("visible");
  jest.advanceTimersByTime(AWAY_AFTER_MS - 1);
  expect(away).toBe(false);
  jest.advanceTimersByTime(1);
  expect(away).toBe(true);
});
