import type { VoiceModel } from "@/shared/api";

const QUALITIES = [
  { id: "fast", name: "Fast", hint: "Quickest, for short and clear dictation", family: "base" },
  { id: "balanced", name: "Balanced", hint: "Good for most speech", family: "small" },
  { id: "accurate", name: "Accurate", hint: "Best with accents and mixed languages, slower", family: "large-v3-turbo" },
] as const;

export interface Quality {
  id: string;
  name: string;
  hint: string;
  model: VoiceModel;
}

export function qualitiesFor(models: readonly VoiceModel[], language: string, inUse: string | null): Quality[] {
  return QUALITIES.flatMap(({ family, ...quality }) => {
    const candidates = models
      .filter((m) => (!m.englishOnly || language === "en") && new RegExp(`^ggml-${family}(\\.en)?(-q\\d_\\d)?\\.bin$`).test(m.file))
      .sort((a, b) => Number(b.englishOnly) - Number(a.englishOnly) || a.sizeMb - b.sizeMb);
    const model = candidates.find((m) => m.file === inUse) ?? candidates.find((m) => m.installed) ?? candidates[0];
    return model ? [{ ...quality, model }] : [];
  });
}
