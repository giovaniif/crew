import { loadReading } from "./readingVoice";

let heard = "";

export const spokenLanguage = (setting: string): string => (setting === "auto" ? (navigator.language ?? "en").slice(0, 2).toLowerCase() : setting);

export function hostSpeaks(setting: string) {
  heard = setting && spokenLanguage(setting);
}

export const currentLanguage = (): string => heard || spokenLanguage(loadReading().lang ?? "en");
