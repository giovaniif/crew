import { expect, test } from "bun:test";
import { isPaste, keysyms } from "./keysyms";

test("text becomes X keys, accents and emoji included", () => {
  expect(keysyms("aã€")).toEqual([0x61, 0xe3, 0x010020ac]);
  expect(keysyms("👇")).toEqual([0x0101f447]);
});

test("line breaks never press Enter, so pasted lines are not run by a terminal or sent by a chat", () => {
  expect(keysyms("a\r\nb\nc\n")).toEqual([0x61, 0x20, 0x62, 0x20, 0x63]);
});

test("this device's paste is Cmd+V on a Mac and Ctrl+V elsewhere", () => {
  const key = (k: object) => ({ key: "v", code: "KeyV", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...k });
  expect(isPaste(key({ metaKey: true }), true)).toBe(true);
  expect(isPaste(key({ ctrlKey: true }), true)).toBe(false);
  expect(isPaste(key({ ctrlKey: true }), false)).toBe(true);
  expect(isPaste(key({ ctrlKey: true, shiftKey: true, key: "V" }), false)).toBe(false);
});

test("paste is found by its place on a keyboard without Latin letters, and by its letter on one with them", () => {
  const ctrl = { metaKey: false, ctrlKey: true, altKey: false, shiftKey: false };
  expect(isPaste({ ...ctrl, key: "м", code: "KeyV" }, false)).toBe(true);
  expect(isPaste({ ...ctrl, key: "v", code: "Period" }, false)).toBe(true);
  expect(isPaste({ ...ctrl, key: "k", code: "KeyV" }, false)).toBe(false);
});
