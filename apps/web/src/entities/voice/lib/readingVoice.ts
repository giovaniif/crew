const KEY = "yard.voice.reading";

export interface ReadingChoice {
  voice?: string;
  lang?: string;
  browser?: boolean;
}

const CREW = "crew:";

export const CREW_VOICES = Array.from({ length: 10 }, (_, i) => ({
  value: `${CREW}${i}`,
  label: i < 5 ? `Crew · female ${i + 1}` : `Crew · male ${i - 4}`,
}));

export function crewVoice(choice: ReadingChoice): number | null {
  if (choice.browser) return null;
  const chosen = choice.voice?.startsWith(CREW) ? Number(choice.voice.slice(CREW.length)) : 0;
  return Number.isInteger(chosen) && chosen >= 0 && chosen < CREW_VOICES.length ? chosen : 0;
}

export interface VoiceLike {
  voiceURI: string;
  name: string;
  lang: string;
  localService?: boolean;
  default?: boolean;
}

export function loadReading(): ReadingChoice {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return {
      ...(typeof saved.voice === "string" && saved.voice ? { voice: saved.voice } : {}),
      ...(typeof saved.lang === "string" && saved.lang ? { lang: saved.lang } : {}),
      ...(saved.browser === true ? { browser: true } : {}),
    };
  } catch {
    return {};
  }
}

export function saveReading(next: ReadingChoice): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}

export function voiceLanguage(voice: VoiceLike): string {
  return voice.lang.toLowerCase().split(/[-_]/)[0] ?? "";
}

const region = (voice: VoiceLike) => voice.lang.replace("_", "-").toLowerCase();

export function voicesFor<V extends VoiceLike>(voices: readonly V[], language: string): V[] {
  const wanted = !language || language === "auto" ? voices : voices.filter((v) => voiceLanguage(v) === language);
  return [...wanted].sort(
    (a, b) => Number(b.localService !== false) - Number(a.localService !== false) || region(a).localeCompare(region(b)) || a.name.localeCompare(b.name),
  );
}

export function readingFor<V extends VoiceLike>(voices: readonly V[], choice: ReadingChoice): { voice?: V; lang?: string } {
  const voice = choice.voice ? voices.find((v) => v.voiceURI === choice.voice) : undefined;
  if (voice) return { voice, lang: voice.lang };
  return choice.lang && choice.lang !== "auto" ? { lang: choice.lang } : {};
}
