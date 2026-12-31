import { expect, test } from "bun:test";
import { leavesWorkspace } from "./leavesWorkspace";

const page = (inFront: boolean) => ({ querySelector: () => (inFront ? ({} as Element) : null) }) as unknown as Document;
const pressed = (inField: boolean, defaultPrevented = false) => ({
  defaultPrevented,
  target: { closest: () => (inField ? {} : null) } as unknown as EventTarget,
});

test("Escape leaves the workspace unless something nearer wants the key", () => {
  expect(leavesWorkspace(pressed(false), page(false))).toBe(true);
  expect(leavesWorkspace(pressed(true), page(false))).toBe(false);
  expect(leavesWorkspace(pressed(false), page(true))).toBe(false);
  expect(leavesWorkspace(pressed(false, true), page(false))).toBe(false);
});
