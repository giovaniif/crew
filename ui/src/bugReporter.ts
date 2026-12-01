// The floating bug reporter: what this browser remembers about it, which
// agent receives a report, and the text one carries. Pure, so bun test
// covers it; the button and popover are in BugReporter.tsx.
import { useEffect, useState } from "react";
import type { Agent } from "./protocol";

/** The Fixer agent's handle (`handleOf`: its name, "Fixer"). */
export const FIXER_HANDLE = "fixer";
export const BUG_REPORTER_SIZE = 44;
export const BUG_REPORTER_MARGIN = 8;

export interface BugReporterPlace {
  /** The button is on the page. */
  on: boolean;
  /** Its top left, once dragged. Null: the bottom right corner. */
  x: number | null;
  y: number | null;
}

const KEY = "yard.bugReporter";
const EVENT = "switchyard:bug-reporter";
const OFF: BugReporterPlace = { on: true, x: null, y: null };

/** What this browser saved, or the default. Junk and storage failures read
 *  as the default: a bug reporter that cannot remember where it is still
 *  reports bugs. */
export function loadBugReporter(): BugReporterPlace {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return OFF;
    const v = JSON.parse(raw) as Partial<BugReporterPlace>;
    return {
      on: typeof v.on === "boolean" ? v.on : true,
      x: typeof v.x === "number" && Number.isFinite(v.x) ? v.x : null,
      y: typeof v.y === "number" && Number.isFinite(v.y) ? v.y : null,
    };
  } catch {
    return OFF;
  }
}

export function saveBugReporter(place: BugReporterPlace): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(place));
  } catch {
    // A full or private storage only costs the remembered place.
  }
  window.dispatchEvent(new Event(EVENT));
}

/** Keep the button on screen, with a margin, whatever the window size. */
export function clampReporter(
  x: number,
  y: number,
  width = window.innerWidth,
  height = window.innerHeight,
): { x: number; y: number } {
  const maxX = Math.max(BUG_REPORTER_MARGIN, width - BUG_REPORTER_SIZE - BUG_REPORTER_MARGIN);
  const maxY = Math.max(BUG_REPORTER_MARGIN, height - BUG_REPORTER_SIZE - BUG_REPORTER_MARGIN);
  return {
    x: Math.min(Math.max(BUG_REPORTER_MARGIN, Math.round(x)), maxX),
    y: Math.min(Math.max(BUG_REPORTER_MARGIN, Math.round(y)), maxY),
  };
}

/** The agent reports go to: one called Fixer, here rather than on a host.
 *  Renaming it keeps the reports coming: one whose own instructions say it
 *  handles bug reports is the same agent under another name. */
export function fixerAgent(agents: Agent[]): Agent | undefined {
  const local = (a: Agent) => (a.host ?? "local") === "local";
  const named = agents.filter((a) => (a.handle ?? a.name).toLowerCase() === FIXER_HANDLE || a.name.trim().toLowerCase() === FIXER_HANDLE);
  const chosen = named.find(local) ?? named[0];
  if (chosen) return chosen;
  const described = agents.filter((a) => /bug[- ]?(report|fix)/i.test(`${a.about} ${a.instructions ?? ""}`));
  return described.find(local) ?? described[0];
}

/** What the Fixer gets: the owner's words, and where they were. */
export function reportMessage(text: string, where: string, at: Date): string {
  const lines = ["Bug report from the Switchyard app."];
  const note = text.trim();
  if (note) lines.push("", note);
  lines.push("", `Page: ${where || "#/"}`, `Sent: ${at.toISOString()}`);
  return lines.join("\n");
}

/** The saved place, shared by the button and the Settings switch: a change
 *  in one is a change in the other, without a reload. */
export function useBugReporterSetting(): {
  place: BugReporterPlace;
  update: (patch: Partial<BugReporterPlace>) => void;
} {
  const [place, setPlace] = useState(loadBugReporter);
  useEffect(() => {
    const read = () => setPlace(loadBugReporter());
    window.addEventListener(EVENT, read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener(EVENT, read);
      window.removeEventListener("storage", read);
    };
  }, []);
  const update = (patch: Partial<BugReporterPlace>) => saveBugReporter({ ...loadBugReporter(), ...patch });
  return { place, update };
}
