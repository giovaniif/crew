import type { VoiceAudio, VoiceLive } from "./protocol";

export interface Hearing {
  audio(data: string): void;
  stop(): void;
  cancel(): void;
}

export interface VoiceLine {
  text: string;
  language: string;
  voice: number;
}

export interface VoiceLink {
  host: string;
  language: string;
  warm(speak: boolean): void;
  listen(heard: (message: VoiceLive) => void): Hearing;
  speak(line: VoiceLine, said: (message: VoiceAudio) => void): { cancel(): void };
}

export interface VoiceHost {
  transcribes: boolean;
  link: VoiceLink | null;
}
