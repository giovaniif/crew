import type { VoiceAudio, VoiceLink } from "@/shared/api";
import { resumeShared, sharedContext } from "./audioContext";
import { base64ToPcm } from "./pcm";
import { speechChunks } from "./voice";

const FIRST_MAX = 70;
const SECOND_MAX = 80;
const NEXT_MAX = 140;
const SILENT_MS = 8_000;
const LEAD_S = 0.04;

function opener(text: string): string {
  const sentence = text.match(/^.{3,}?[.!?]+(?=\s|$)/)?.[0] ?? text;
  if (sentence.length <= FIRST_MAX) return sentence;
  const clause = [...sentence.slice(0, FIRST_MAX).matchAll(/[,;:](?=\s)/g)].pop();
  if (clause && clause.index >= 12) return sentence.slice(0, clause.index + 1);
  return speechChunks(sentence, FIRST_MAX)[0] ?? sentence;
}

export function readingChunks(text: string, opening: boolean): string[] {
  const whole = text.trim();
  if (!opening) return speechChunks(whole, NEXT_MAX);
  if (!whole) return [];
  const first = opener(whole);
  const [second, ...others] = speechChunks(whole.slice(first.length).trim(), SECOND_MAX);
  return [first, ...(second ? [second] : []), ...speechChunks(others.join(" "), NEXT_MAX)];
}

export class HostReader {
  private lines: { text: string; cancel(): void }[] = [];
  private playing = new Set<AudioBufferSourceNode>();
  private until = 0;
  private opened = false;
  private over = false;
  private silent: ReturnType<typeof setTimeout> | null = null;
  private finish: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private link: VoiceLink,
    private voice: number,
    private language: string,
    private done: () => void,
    private failed: (unread: string) => void,
  ) {}

  add(text: string) {
    if (this.over) return;
    if (this.finish) clearTimeout(this.finish);
    this.finish = null;
    for (const chunk of readingChunks(text, !this.opened)) {
      this.opened = true;
      const line = { text: chunk, cancel: () => {} };
      this.lines.push(line);
      line.cancel = this.link.speak({ text: chunk, language: this.language, voice: this.voice }, (message) => this.said(line, message)).cancel;
    }
    if (!this.lines.length) return this.settle();
    this.watch();
  }

  hush() {
    this.over = true;
    this.clear();
    for (const line of this.lines) line.cancel();
    this.lines = [];
    for (const source of this.playing) {
      try {
        source.stop();
      } catch {}
    }
    this.playing.clear();
  }

  private clear() {
    if (this.silent) clearTimeout(this.silent);
    if (this.finish) clearTimeout(this.finish);
    this.silent = null;
    this.finish = null;
  }

  private watch() {
    if (this.silent) clearTimeout(this.silent);
    this.silent = setTimeout(() => this.fail(), SILENT_MS);
  }

  private fail() {
    if (this.over) return;
    const unread = this.lines.map((line) => line.text).join(" ");
    this.hush();
    this.failed(unread);
  }

  private said(line: { text: string }, message: VoiceAudio) {
    if (this.over) return;
    if (message.kind === "error") return this.fail();
    if (message.kind === "audio") {
      this.watch();
      try {
        return this.play(base64ToPcm(message.data), message.rate);
      } catch {
        return this.fail();
      }
    }
    this.lines = this.lines.filter((other) => other !== line);
    if (!this.lines.length) this.settle();
  }

  private play(samples: Float32Array<ArrayBuffer>, rate: number) {
    const ctx = sharedContext();
    if (!ctx) return this.fail();
    resumeShared();
    const buffer = ctx.createBuffer(1, samples.length, rate);
    buffer.copyToChannel(samples, 0);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    const at = Math.max(ctx.currentTime + LEAD_S, this.until);
    this.until = at + buffer.duration;
    source.onended = () => this.playing.delete(source);
    this.playing.add(source);
    source.start(at);
  }

  private settle() {
    if (this.silent) clearTimeout(this.silent);
    this.silent = null;
    const left = Math.max(0, this.until - (sharedContext()?.currentTime ?? 0));
    this.finish = setTimeout(() => {
      if (this.over) return;
      this.over = true;
      this.done();
    }, left * 1000);
  }
}
