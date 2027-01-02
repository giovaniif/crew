import { type Gate, type Hearing, RATE } from "./engine";

export type Heard =
  | { kind: "speech"; on: boolean }
  | { kind: "partial"; segment: number; text: string }
  | { kind: "final"; segment: number; text: string }
  | { kind: "done" }
  | { kind: "error"; message: string };

const ms = (n: number) => Math.round((n * RATE) / 1000);

const FRAME = 512;
const PREROLL = ms(400);
const PARTIAL_EVERY = ms(300);
const FIRST_WORD = ms(350);
const QUIET = ms(300);
const SETTLED = ms(120);
const TAIL = ms(240);
const HOLD = ms(650);
const HOLD_UNFINISHED = ms(1800);
const LONGEST = ms(12_000);
const SHORTEST_CUT = ms(3_000);
const KEEP_AFTER_CUT = ms(1_500);
const CUT_WINDOW = ms(200);

const UNFINISHED = new Set(
  (
    "a o as os um uma e ou mas que se de do da dos das no na nos nas em com sem por para pra pro ao à aos às como quando porque então tipo " +
    "the an and or but that if of in on at with without by for to from as when because so then like " +
    "el la los las un una y pero del al con sin por como cuando porque entonces"
  ).split(" "),
);

export function unfinished(text: string): boolean {
  if (/[,;:…-]\s*$/.test(text)) return true;
  const last = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .trim()
    .split(/\s+/)
    .pop();
  return !!last && UNFINISHED.has(last);
}

const open = (text: string) => text.replace(/[\s.…]+$/, "");

export function quietest(samples: Float32Array, from: number, to: number): number {
  let best = from;
  let least = Number.POSITIVE_INFINITY;
  for (let at = from; at + CUT_WINDOW <= to; at += CUT_WINDOW / 4) {
    let energy = 0;
    for (let i = at; i < at + CUT_WINDOW; i++) energy += samples[i]! * samples[i]!;
    if (energy < least) {
      least = energy;
      best = at + CUT_WINDOW / 2;
    }
  }
  return best;
}

export class Listener {
  private audio = new Float32Array(ms(30_000));
  private length = 0;
  private frame = new Float32Array(FRAME);
  private framed = 0;
  private speaking = false;
  private quiet = true;
  private speechEnd = 0;
  private decoded = 0;
  private text = "";
  private shown = "";
  private segment = 0;
  private gap = PARTIAL_EVERY;
  private pumping = false;
  private stirred = false;
  private stopping = false;
  private closed = false;

  constructor(
    private hearing: Hearing,
    private gate: Gate,
    private emit: (heard: Heard) => void,
    private clock: () => number = () => performance.now(),
  ) {}

  push(samples: Float32Array) {
    if (this.closed || this.stopping) return;
    for (let at = 0; at < samples.length; ) {
      const taken = Math.min(FRAME - this.framed, samples.length - at);
      this.frame.set(samples.subarray(at, at + taken), this.framed);
      this.framed += taken;
      at += taken;
      if (this.framed === FRAME) {
        this.framed = 0;
        this.take(this.frame, this.gate.voiced(this.frame.slice()));
      }
    }
    void this.pump();
  }

  stop() {
    if (this.closed) return;
    this.stopping = true;
    if (this.framed) {
      this.frame.fill(0, this.framed);
      this.framed = 0;
      this.take(this.frame, this.gate.voiced(this.frame.slice()));
    }
    void this.pump();
  }

  cancel() {
    this.closed = true;
  }

  private append(samples: Float32Array) {
    if (this.length + samples.length > this.audio.length) {
      const larger = new Float32Array(this.audio.length * 2);
      larger.set(this.audio.subarray(0, this.length));
      this.audio = larger;
    }
    this.audio.set(samples, this.length);
    this.length += samples.length;
  }

  private drop(count: number) {
    this.audio.copyWithin(0, count, this.length);
    this.length -= count;
  }

  private take(frame: Float32Array, voiced: boolean) {
    this.append(frame);
    if (voiced) {
      this.speaking = true;
      this.speechEnd = this.length;
      this.tellSpeech(true);
      return;
    }
    if (!this.speaking) {
      if (this.length > PREROLL) this.drop(this.length - PREROLL);
      return;
    }
    if (this.length - this.speechEnd >= QUIET) this.tellSpeech(false);
  }

  private tellSpeech(on: boolean) {
    if (this.quiet === !on) return;
    this.quiet = !on;
    this.emit({ kind: "speech", on });
  }

  private get covered(): boolean {
    return this.decoded >= Math.min(this.speechEnd + SETTLED, this.length);
  }

  private async pump() {
    this.stirred = true;
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.stirred && !this.closed) {
        this.stirred = false;
        if (await this.step()) this.stirred = true;
      }
    } catch (error) {
      if (this.closed) return;
      this.closed = true;
      this.emit({ kind: "error", message: String((error as Error)?.message ?? error) });
    } finally {
      this.pumping = false;
    }
  }

  private async step(): Promise<boolean> {
    if (!this.speaking) return this.finish();
    if (this.length >= LONGEST) {
      await this.split();
      return true;
    }
    const silence = this.length - this.speechEnd;
    if (this.covered && (this.stopping || silence >= (unfinished(this.text) ? HOLD_UNFINISHED : HOLD))) {
      this.close();
      return true;
    }
    const due = this.length >= PREROLL + FIRST_WORD && this.length - this.decoded >= this.gap && this.speechEnd + SETTLED > this.decoded;
    const trailing = silence >= SETTLED && !this.covered;
    if (!this.stopping && !due && !trailing) return false;
    const upTo = this.length;
    const text = await this.hear(0, upTo);
    if (this.closed) return false;
    this.decoded = upTo;
    this.text = text;
    this.show();
    return true;
  }

  private finish(): boolean {
    if (!this.stopping) return false;
    this.closed = true;
    this.emit({ kind: "done" });
    return false;
  }

  private async hear(from: number, to: number): Promise<string> {
    const samples = new Float32Array(to - from + TAIL);
    samples.set(this.audio.subarray(from, to));
    const started = this.clock();
    const text = await this.hearing.decode(samples);
    this.gap = Math.max(PARTIAL_EVERY, ms((this.clock() - started) * 1.5));
    return text;
  }

  private show() {
    const text = open(this.text);
    if (text === this.shown) return;
    this.shown = text;
    this.emit({ kind: "partial", segment: this.segment, text });
  }

  private settle(text: string) {
    this.emit({ kind: "final", segment: this.segment, text });
    this.segment++;
    this.text = "";
    this.shown = "";
  }

  private close() {
    this.tellSpeech(false);
    this.settle(this.text);
    this.drop(Math.max(0, this.length - PREROLL));
    this.speaking = false;
    this.decoded = 0;
    this.speechEnd = 0;
  }

  private async split() {
    const cut = quietest(this.audio, SHORTEST_CUT, this.length - KEEP_AFTER_CUT);
    const upTo = this.length;
    const before = await this.hear(0, cut);
    const after = await this.hear(cut, upTo);
    if (this.closed) return;
    this.settle(unfinished(before) ? open(before) : before);
    this.drop(cut);
    this.speechEnd = Math.max(0, this.speechEnd - cut);
    this.decoded = upTo - cut;
    this.text = after;
    this.show();
  }
}
