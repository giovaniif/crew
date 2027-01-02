import type { Item } from "@/shared/api";
import { plainLine } from "@/shared/lib";
import { type Phrases, phrasesFor } from "./phrases";

export const SILENCE_MS = 1500;

export const SPEAK_MAX = 2500;

const ENGLISH = phrasesFor("en");
const ENDS_SENTENCE = /[.!?:;…]["')\]]*$/;
const FENCE = /^\s{0,3}(```|~~~)/;
const TABLE_DELIMITER = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$/;
const HEADING = /^\s{0,3}#{1,6}\s+(.*?)(\s+#+)?\s*$/;
const LIST_ITEM = /^\s*(?:[-*+]|\d{1,9}[.)])\s+(.*)$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;

const sentence = (s: string) => (s && !ENDS_SENTENCE.test(s) ? `${s}.` : s);

function withoutTags(line: string): string {
  let text = line;
  let before: string;
  do {
    before = text;
    text = text.replace(/<\/?[a-zA-Z][^>]*>/g, "");
  } while (text !== before);
  return text;
}

function inlineSpeech(line: string, link: string): string {
  const text = line
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<?https?:\/\/[^\s>)]+>?/g, link)
    .replace(/`([^`]*)`/g, "$1");
  return withoutTags(text)
    .replace(/\*\*|__|~~/g, "")
    .replace(/(^|[\s(])[*_](?=\S)/g, "$1")
    .replace(/(\S)[*_](?=[\s).,!?:;]|$)/g, "$1");
}

export function speakable(markdown: string, max = SPEAK_MAX, phrases: Phrases = ENGLISH): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const parts: string[] = [];
  let para: string[] = [];
  const endPara = () => {
    const text = para.join(" ").trim();
    if (text) parts.push(sentence(text));
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (FENCE.test(line)) {
      endPara();
      i++;
      while (i < lines.length && !FENCE.test(lines[i])) i++;
      parts.push(phrases.code);
      continue;
    }
    if (line.includes("|") && TABLE_DELIMITER.test(lines[i + 1] ?? "")) {
      endPara();
      i += 2;
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) i++;
      i--;
      parts.push(phrases.table);
      continue;
    }
    if (!line.trim()) {
      endPara();
      continue;
    }
    const heading = line.match(HEADING);
    const item = !heading && line.match(LIST_ITEM);
    if (heading || item) {
      endPara();
      const text = inlineSpeech((heading ?? item)![1], phrases.link).trim();
      if (text) parts.push(sentence(text));
      continue;
    }
    const quote = line.match(QUOTE);
    para.push(inlineSpeech(quote ? quote[1] : line, phrases.link).trim());
  }
  const tail = para.join(" ").trim();
  if (tail) parts.push(tail);
  const text = parts.join(" ").replace(/\s+/g, " ").trim();
  return cap(text, max, phrases);
}

function cap(text: string, max: number, phrases: Phrases): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const end = Math.max(head.lastIndexOf(". "), head.lastIndexOf("! "), head.lastIndexOf("? "));
  const cut = end > max / 2 ? head.slice(0, end + 1) : `${head.slice(0, head.lastIndexOf(" ")).trimEnd()}…`;
  return `${cut} ${phrases.rest}`;
}

const SETTLES = /[.!?…:]["')\]*_]*\s|\n\s*\n|\n(?=\s*(?:[-*+]|\d{1,9}[.)]|#{1,6})\s)/g;

export function settledPart(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  let fence = -1;
  lines.forEach((line, i) => {
    if (FENCE.test(line)) fence = fence < 0 ? i : -1;
  });
  let kept = fence < 0 ? lines : lines.slice(0, fence);
  let table = kept.length;
  while (table > 0 && kept[table - 1]!.includes("|")) table--;
  if (table < kept.length) kept = kept.slice(0, table);
  const cutShort = kept.length < lines.length;
  const text = kept.join("\n") + (cutShort ? "\n\n" : "");
  let end = 0;
  for (const match of text.matchAll(SETTLES)) {
    const at = match.index + match[0].length;
    const line = text.slice(text.lastIndexOf("\n", at - 1) + 1, at);
    if ((line.split("`").length - 1) % 2 === 0) end = at;
  }
  return end ? `${text.slice(0, end)}\n\n` : "";
}

export function unsaid(text: string, said: string, whole: boolean): string {
  if (text.startsWith(said)) return text.slice(said.length).trim();
  if (!whole) return "";
  let same = 0;
  while (same < said.length && text[same] === said[same]) same++;
  return text.slice(text.lastIndexOf(" ", same) + 1).trim();
}

export function speechChunks(text: string, max = 200): string[] {
  const sentences =
    text
      .match(/[^.!?]+(?:[.!?]+["')\]]*|$)/g)
      ?.map((s) => s.trim())
      .filter(Boolean) ?? [];
  const pieces = sentences.flatMap((s) => {
    if (s.length <= max) return [s];
    const out: string[] = [];
    let cur = "";
    for (const word of s.split(/\s+/)) {
      if (cur && cur.length + 1 + word.length > max) {
        out.push(cur);
        cur = word;
      } else cur = cur ? `${cur} ${word}` : word;
    }
    if (cur) out.push(cur);
    return out;
  });
  const chunks: string[] = [];
  for (const p of pieces) {
    const last = chunks[chunks.length - 1];
    if (last !== undefined && last.length + 1 + p.length <= max) chunks[chunks.length - 1] = `${last} ${p}`;
    else chunks.push(p);
  }
  return chunks;
}

export interface Heard {
  text: string;
  final: boolean;
}

export interface Mark {
  i: number;
  words: number;
}

export const START: Mark = { i: 0, words: 0 };

const spokenWords = (text: string) => text.trim().split(/\s+/).filter(Boolean);

export function heardText(results: Heard[], from: Mark = START): string {
  const head = results[from.i] ? spokenWords(results[from.i].text).slice(from.words).join(" ") : "";
  const rest = results.slice(from.i + 1).map((r) => r.text.trim());
  return [head, ...rest].filter(Boolean).join(" ");
}

export function markEnd(results: Heard[]): Mark {
  const last = results[results.length - 1];
  if (!last || last.final) return { i: results.length, words: 0 };
  return { i: results.length - 1, words: spokenWords(last.text).length };
}

export function joinDictation(base: string, spoken: string): string {
  if (!spoken) return base;
  if (!base || /\s$/.test(base)) return base + spoken;
  return `${base} ${spoken}`;
}

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s']/gu, " ")
    .split(/\s+/)
    .filter(Boolean);

export function isEcho(heard: string, speaking: string): boolean {
  const got = words(heard);
  if (got.length === 0) return true;
  const said = new Set(words(speaking));
  return got.filter((w) => said.has(w)).length / got.length >= 0.7;
}

export function isStopWord(text: string): boolean {
  return /^(?:ok(?:ay)? )?(?:stop(?: it| talking| speaking)?|quiet|be quiet|silence|shh+|hush|cancel|enough|par[ae](?: de falar)?|parou|chega|silêncio|quieto|cancela|basta|silencio|cállate)$/.test(
    words(text).join(" "),
  );
}

export function noRecognitionText(place: "browser" | "macApp" | "app"): string {
  if (place === "macApp") return "This app's window can't listen. Open Crew in Safari or Chrome, or use your Mac's dictation (press the microphone key twice).";
  if (place === "app") return "This app's window can't listen. Open Crew in a browser, or use your system's dictation.";
  return "Voice input is not available in this browser. Chrome, Edge and Safari have it.";
}

export function recognitionProblem(code: string, message?: string): string | null {
  switch (code) {
    case "transcription":
      return message ? `Voice input could not be transcribed: ${message}` : "Voice input could not be transcribed. Try again.";
    case "no-speech":
    case "aborted":
      return null;
    case "not-allowed":
      return "The microphone is blocked. Allow it in the site's settings, or for Crew in System Settings › Privacy & Security › Microphone.";
    case "service-not-allowed":
      return "Speech recognition is not allowed here. Allow it in System Settings › Privacy & Security › Speech Recognition, or try another browser.";
    case "audio-capture":
      return "No microphone was found.";
    case "network":
      return "Speech recognition needs a network connection.";
    default:
      return `Voice input stopped (${code}).`;
  }
}

export type CueKind = "answer" | "approval" | "failed" | "stopped";

export interface Cue {
  kind: CueKind;
  text: string;
}

function turnStart(items: Item[]): number {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === "user" && !it.steered) return i + 1;
  }
  return 0;
}

function failure(turn: Item[], phrases: Phrases): Cue {
  const err = [...turn].reverse().find((it) => it.kind === "error");
  const why = err?.kind === "error" ? plainLine(err.message, 200) : "";
  return { kind: "failed", text: why ? phrases.failedFor(why) : phrases.failed };
}

export interface Saying {
  turn: string;
  text: string;
}

const turnKey = (items: Item[]) => items[turnStart(items) - 1]?.key ?? "start";

export function voiceSaying(items: Item[], phrases: Phrases = ENGLISH): Saying {
  const text = items
    .slice(turnStart(items))
    .map((it) => (it.kind === "assistant" && !it.task ? speakable(it.streaming ? settledPart(it.text) : it.text, Number.POSITIVE_INFINITY, phrases) : ""))
    .filter(Boolean)
    .map(sentence)
    .join(" ");
  return { turn: turnKey(items), text: cap(text, SPEAK_MAX, phrases) };
}

export function voiceCue(items: Item[], phrases: Phrases = ENGLISH): { key: string; turn: string; cue: Cue } | null {
  const turn = items.slice(turnStart(items));
  const heading = turnKey(items);
  const ask = [...turn].reverse().find((it) => it.kind === "approval" && it.decision === null && !it.unanswered);
  if (ask?.kind === "approval") {
    const what = plainLine([ask.title, ask.detail].filter(Boolean).join(": "), 200);
    return { key: `approval:${ask.key}`, turn: heading, cue: { kind: "approval", text: what ? phrases.approvalFor(what) : phrases.approval } };
  }
  const end = [...turn].reverse().find((it) => it.kind === "turn");
  if (end?.kind !== "turn" || end.status === "running") return null;
  const key = `turn:${end.key}:${end.status}`;
  if (end.status === "interrupted") return { key, turn: heading, cue: { kind: "stopped", text: "" } };
  if (end.status === "failed") return { key, turn: heading, cue: failure(turn, phrases) };
  const answer = [...turn].reverse().find((it) => it.kind === "assistant" && !it.task && it.text.trim());
  const text = answer?.kind === "assistant" ? speakable(answer.text, SPEAK_MAX, phrases) : "";
  return { key, turn: heading, cue: { kind: "answer", text: text || phrases.done } };
}

export type VoicePhase = "off" | "listening" | "waiting" | "speaking";

export interface VoiceMode {
  phase: VoicePhase;
  after: "listen" | "wait" | "more";
}

export const VOICE_OFF: VoiceMode = { phase: "off", after: "listen" };

export type VoiceInput =
  | { type: "on"; quiet?: boolean }
  | { type: "saying"; text: string }
  | { type: "rest"; text: string }
  | { type: "off" }
  | { type: "heard" }
  | { type: "silence"; hasText: boolean }
  | { type: "sent" }
  | { type: "cue"; cue: Cue }
  | { type: "spoken" }
  | { type: "stop" }
  | { type: "failed" };

export type VoiceEffect =
  | { do: "listen" }
  | { do: "unlisten" }
  | { do: "speak"; text: string }
  | { do: "add"; text: string }
  | { do: "hush" }
  | { do: "arm" }
  | { do: "disarm" }
  | { do: "send" };

const GREETING = "Voice mode on.";

export function voiceStep(mode: VoiceMode, input: VoiceInput): { mode: VoiceMode; effects: VoiceEffect[] } {
  const same = { mode, effects: [] as VoiceEffect[] };
  const speak = (text: string, after: VoiceMode["after"]) => ({
    mode: { phase: "speaking" as const, after },
    effects: [...(mode.phase === "speaking" ? [{ do: "hush" } as const] : []), { do: "listen" } as const, { do: "speak", text } as const],
  });
  const settle = (effects: VoiceEffect[]) =>
    mode.after !== "listen"
      ? { mode: { phase: "waiting" as const, after: "listen" as const }, effects: [...effects, { do: "unlisten" } as const] }
      : { mode: { phase: "listening" as const, after: "listen" as const }, effects };

  const hear = { mode: { phase: "listening" as const, after: "listen" as const }, effects: [{ do: "listen" } as const] };

  if (input.type === "on") return mode.phase !== "off" ? same : input.quiet ? hear : speak(GREETING, "listen");
  if (mode.phase === "off") return same;
  switch (input.type) {
    case "off":
    case "failed":
      return { mode: VOICE_OFF, effects: [{ do: "disarm" }, { do: "hush" }, { do: "unlisten" }] };
    case "heard":
      if (mode.phase === "listening") return { mode, effects: [{ do: "arm" }] };
      if (mode.phase === "speaking") return { mode: { phase: "listening", after: "listen" }, effects: [{ do: "hush" }, { do: "arm" }] };
      return same;
    case "silence":
      return mode.phase === "listening" && input.hasText ? { mode, effects: [{ do: "disarm" }, { do: "send" }] } : same;
    case "sent":
      if (mode.phase === "waiting") return same;
      return {
        mode: { phase: "waiting", after: "listen" },
        effects: [...(mode.phase === "speaking" ? [{ do: "hush" } as const] : []), { do: "disarm" }, { do: "unlisten" }],
      };
    case "saying":
      if (mode.phase === "speaking" && mode.after === "more") return { mode, effects: [{ do: "add", text: input.text }] };
      return mode.phase === "waiting" ? speak(input.text, "more") : same;
    case "rest":
      if (mode.phase === "speaking" && mode.after === "more")
        return { mode: { phase: "speaking", after: "listen" }, effects: input.text ? [{ do: "add", text: input.text }] : [] };
      if (mode.phase !== "waiting") return same;
      return input.text ? speak(input.text, "listen") : hear;
    case "cue":
      if (input.cue.kind === "stopped") return mode.phase === "waiting" ? { mode: { phase: "listening", after: "listen" }, effects: [{ do: "listen" }] } : same;
      return speak(input.cue.text, input.cue.kind === "approval" ? "wait" : "listen");
    case "spoken":
      return mode.phase === "speaking" ? settle([]) : same;
    case "stop":
      return mode.phase === "speaking" ? settle([{ do: "hush" }]) : same;
  }
}
