// Which text colour reads on a coloured fill: WCAG 2's relative luminance and
// contrast ratio. A mate's answers are bubbles in its own colour, and the
// owner asked for white or black text, whichever contrasts more.
import type { AgentColor } from "./protocol";
import { AGENT_RGB } from "./faces";

export type RGB = readonly [number, number, number];
export type Ink = "light" | "dark";

/** The two inks, as the --bubble-ink-* tokens in styles.css (a test keeps them equal). */
export const INK: Record<Ink, RGB> = { light: [255, 255, 255], dark: [0, 0, 0] };

/** WCAG 2 relative luminance of an sRGB colour: 0 for black, 1 for white. */
export function luminance([r, g, b]: RGB): number {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast ratio, 1 to 21, whichever colour is lighter. */
export function contrast(a: RGB, b: RGB): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** White or black text on `fill`, whichever has the higher contrast. */
export const inkOn = (fill: RGB): Ink => (contrast(fill, INK.light) > contrast(fill, INK.dark) ? "light" : "dark");

export const bubbleInk = (color: AgentColor): Ink => inkOn(AGENT_RGB[color] ?? AGENT_RGB.slate);

/** The classes of a mate's answer bubble: its colour's fill and the ink that reads on it. */
export const mateBubbleClass = (color: AgentColor) => `mate-bubble agent-${color} ink-${bubbleInk(color)}`;
