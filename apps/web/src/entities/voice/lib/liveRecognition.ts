import type { Hearing, VoiceLink, VoiceLive } from "@/shared/api";
import { resumeShared, sharedContext, wakeOnTouch } from "./audioContext";
import { Downsampler, pcmToBase64 } from "./pcm";
import { captureError } from "./serverRecognition";

const LAST_WORDS_MS = 4_000;
const LAST_SOUND_MS = 80;

export function canStream(): boolean {
  return !!navigator.mediaDevices?.getUserMedia && typeof (window as any).AudioContext === "function" && typeof (window as any).AudioWorkletNode === "function";
}

export class Transcript {
  private texts = new Map<number, { text: string; final: boolean }>();

  hear(message: VoiceLive): boolean {
    if (message.kind !== "partial" && message.kind !== "final") return false;
    this.texts.set(message.segment, { text: message.text, final: message.kind === "final" });
    return true;
  }

  results() {
    return [...this.texts.entries()].sort(([a], [b]) => a - b).map(([, heard]) => Object.assign([{ transcript: heard.text }], { isFinal: heard.final }));
  }
}

let capture: { ctx: AudioContext; ready: Promise<void> } | null = null;

function captureReady(ctx: AudioContext): Promise<void> {
  if (capture?.ctx !== ctx) {
    const ready = ctx.audioWorklet.addModule(new URL("voice-capture.js", document.baseURI).href);
    capture = { ctx, ready };
    ready.catch(() => {
      capture = null;
    });
  }
  return capture!.ready;
}

export class LiveRecognition {
  readonly live = true;
  continuous = true;
  interimResults = true;
  onresult: ((e: any) => void) | null = null;
  onerror: ((e: any) => void) | null = null;
  onend: (() => void) | null = null;

  private transcript = new Transcript();
  private hearing: Hearing | null = null;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private node: AudioWorkletNode | null = null;
  private asleep: (() => void) | null = null;
  private lastSound: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private ended = false;

  constructor(private link: VoiceLink) {}

  start() {
    sharedContext();
    resumeShared();
    this.link.warm(false);
    void this.open();
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    if (!this.hearing || !this.node) {
      this.release();
      return this.end();
    }
    this.lastSound = setTimeout(() => this.hush(), LAST_SOUND_MS);
    this.node.port.postMessage("last");
  }

  private hush() {
    this.release();
    this.hearing?.stop();
    setTimeout(() => this.end(), LAST_WORDS_MS);
  }

  abort() {
    this.stopped = true;
    this.release();
    this.end();
  }

  private async open() {
    try {
      const ctx = sharedContext();
      if (!ctx) throw new Error("This browser cannot record audio.");
      const [stream] = await Promise.all([
        navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then((stream) => {
          this.stream = stream;
          return stream;
        }),
        captureReady(ctx),
      ]);
      if (this.stopped) return this.release();
      resumeShared();
      this.asleep = wakeOnTouch();
      const hearing = this.link.listen((message) => this.heard(message));
      this.hearing = hearing;
      const down = new Downsampler(ctx.sampleRate);
      this.source = ctx.createMediaStreamSource(stream);
      this.node = new AudioWorkletNode(ctx, "crew-capture", { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit" });
      this.node.port.onmessage = (e) => {
        const last = e.data.last;
        hearing.audio(pcmToBase64(down.push(last ?? e.data)));
        if (last && this.stopped) this.hush();
      };
      this.source.connect(this.node);
    } catch (e) {
      this.release();
      if (this.stopped) return;
      this.stopped = true;
      this.onerror?.({ error: captureError(e) });
      this.end();
    }
  }

  private heard(message: VoiceLive) {
    if (this.ended) return;
    if (message.kind === "error") {
      this.release();
      this.stopped = true;
      this.hearing = null;
      this.onerror?.({ error: "transcription", message: message.message });
      return this.end();
    }
    if (message.kind === "done") {
      this.hearing = null;
      return this.end();
    }
    if (this.transcript.hear(message)) this.onresult?.({ results: this.transcript.results() });
  }

  private release() {
    if (this.lastSound) clearTimeout(this.lastSound);
    this.lastSound = null;
    this.asleep?.();
    this.asleep = null;
    if (this.node) this.node.port.onmessage = null;
    this.node?.disconnect();
    this.node = null;
    this.source?.disconnect();
    this.source = null;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
  }

  private end() {
    if (this.ended) return;
    this.ended = true;
    this.hearing?.cancel();
    this.hearing = null;
    this.onend?.();
  }
}
