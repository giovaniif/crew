import { openVoice, SPOKEN_RATE, type Voice } from "./engine";
import { onLines, tell, toPcm } from "./lines";

interface Line {
  id: string;
  text: string;
  language: string;
  voice: number;
  speed: number;
}

export type Said = { id: string } & ({ kind: "audio"; rate: number; data: string } | { kind: "spoken" } | { kind: "error"; message: string });

export class Speaker {
  private queue: Line[] = [];
  private current: Line | null = null;

  constructor(
    private voice: Voice,
    private emit: (said: Said) => void,
  ) {}

  say(line: Line) {
    this.queue.push(line);
    if (!this.current) void this.run();
  }

  cancel(id: string) {
    this.queue = this.queue.filter((line) => line.id !== id);
    if (this.current?.id === id) this.current = { ...this.current, id: "" };
  }

  private async run() {
    for (let line = this.queue.shift(); line; line = this.queue.shift()) {
      this.current = line;
      const { id } = line;
      const wanted = () => this.current?.id === id;
      try {
        const samples = await this.voice.say(line.text, line);
        for (let at = 0; wanted() && at < samples.length; at += SPOKEN_RATE)
          this.emit({ id, kind: "audio", rate: SPOKEN_RATE, data: toPcm(samples.subarray(at, at + SPOKEN_RATE)) });
        if (wanted()) this.emit({ id, kind: "spoken" });
      } catch (error) {
        if (wanted()) this.emit({ id, kind: "error", message: String((error as Error)?.message ?? error) });
      }
    }
    this.current = null;
  }
}

const within = (value: unknown, low: number, high: number, otherwise: number) =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : otherwise;

export function speak(dir: string) {
  const speaker = new Speaker(openVoice(dir), tell);
  onLines((message) => {
    const id = String(message?.id ?? "");
    if (message?.op === "cancel") speaker.cancel(id);
    else if (message?.op === "speak")
      speaker.say({
        id,
        text: String(message.text ?? ""),
        language: String(message.language || "en"),
        voice: Math.round(within(message.voice, 0, 99, 0)),
        speed: within(message.speed, 0.5, 2, 1.05),
      });
  });
  tell({ kind: "ready" });
}
