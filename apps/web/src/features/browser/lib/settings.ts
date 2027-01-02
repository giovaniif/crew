export type Theme = "system" | "light" | "dark";

export interface Profile {
  id: string;
  name: string;
}

export interface BrowserSettings {
  profiles: Profile[];
  profile: string;
  search: string;
  home: string;
  theme: Theme;
}

export const DEFAULT_PROFILE: Profile = { id: "default", name: "Default" };

export const SEARCH_ENGINES = [
  { value: "https://www.google.com/search?q=", label: "Google" },
  { value: "https://duckduckgo.com/?q=", label: "DuckDuckGo" },
  { value: "https://www.bing.com/search?q=", label: "Bing" },
];

const KEY = "crew.browser";

const FRESH: BrowserSettings = { profiles: [DEFAULT_PROFILE], profile: DEFAULT_PROFILE.id, search: SEARCH_ENGINES[0].value, home: "", theme: "system" };

export function readSettings(stored: string | null): BrowserSettings {
  try {
    const saved = { ...FRESH, ...(JSON.parse(stored ?? "{}") as Partial<BrowserSettings>) };
    const others = saved.profiles.filter((p) => p.id !== DEFAULT_PROFILE.id);
    const profiles = [DEFAULT_PROFILE, ...others];
    return { ...saved, profiles, profile: profiles.some((p) => p.id === saved.profile) ? saved.profile : DEFAULT_PROFILE.id };
  } catch {
    return FRESH;
  }
}

export const loadSettings = () => readSettings(globalThis.localStorage?.getItem(KEY) ?? null);

export const saveSettings = (settings: BrowserSettings) => globalThis.localStorage?.setItem(KEY, JSON.stringify(settings));

export function addProfile(settings: BrowserSettings, name: string, id = `p${Date.now().toString(36)}`): BrowserSettings {
  return { ...settings, profiles: [...settings.profiles, { id, name }], profile: id };
}

export function removeProfile(settings: BrowserSettings, id: string): BrowserSettings {
  if (id === DEFAULT_PROFILE.id) return settings;
  const profile = settings.profile === id ? DEFAULT_PROFILE.id : settings.profile;
  return { ...settings, profile, profiles: settings.profiles.filter((p) => p.id !== id) };
}
