import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AGENT_COLORS } from "./agents";
import { AGENT_RGB } from "./faces";
import { INK, bubbleInk, contrast, inkOn, luminance, mateBubbleClass } from "./contrast";

test("relative luminance follows WCAG 2: white is 1, black is 0", () => {
  expect(luminance([255, 255, 255])).toBeCloseTo(1, 6);
  expect(luminance([0, 0, 0])).toBe(0);
  // #777777, the classic grey: 0.184.
  expect(luminance([119, 119, 119])).toBeCloseTo(0.1845, 3);
  // Green weighs most, blue least.
  expect(luminance([0, 255, 0])).toBeGreaterThan(luminance([255, 0, 0]));
  expect(luminance([255, 0, 0])).toBeGreaterThan(luminance([0, 0, 255]));
});

test("contrast is the WCAG ratio, the same both ways", () => {
  expect(contrast([255, 255, 255], [0, 0, 0])).toBeCloseTo(21, 6);
  expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 6);
  expect(contrast([118, 118, 118], [255, 255, 255])).toBeCloseTo(4.54, 2);
  expect(contrast([47, 111, 237], [47, 111, 237])).toBe(1);
});

test("the ink on a fill is whichever of white and black reads better", () => {
  expect(inkOn([255, 255, 255])).toBe("dark");
  expect(inkOn([0, 0, 0])).toBe("light");
  expect(inkOn([255, 221, 0])).toBe("dark");
  expect(inkOn([0, 0, 128])).toBe("light");
  for (const c of AGENT_COLORS) {
    const fill = AGENT_RGB[c];
    const chosen = contrast(fill, INK[bubbleInk(c)]);
    const other = contrast(fill, INK[bubbleInk(c) === "light" ? "dark" : "light"]);
    expect(chosen).toBeGreaterThanOrEqual(other);
    // Every mate colour reaches WCAG AA for body text with its ink.
    expect(chosen).toBeGreaterThanOrEqual(4.5);
  }
  // A light mate gets black text, a dark one white.
  expect(bubbleInk("amber")).toBe("dark");
  expect(bubbleInk("violet")).toBe("light");
  expect(bubbleInk("slate")).toBe("light");
});

test("a mate's bubble carries its colour and its ink", () => {
  expect(mateBubbleClass("amber")).toBe("mate-bubble agent-amber ink-dark");
  expect(mateBubbleClass("violet")).toBe("mate-bubble agent-violet ink-light");
});

test("the inks match the --bubble-ink-* tokens in styles.css", () => {
  const css = readFileSync(join(import.meta.dir, "styles.css"), "utf8");
  const hex = (c: readonly number[]) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
  for (const k of ["light", "dark"] as const) {
    expect(css.match(new RegExp(`--bubble-ink-${k}:\\s*(#[0-9a-fA-F]{6})`))?.[1]?.toLowerCase()).toBe(hex(INK[k]));
  }
});
