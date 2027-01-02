const KEY = "yard.voice.used";
const LATELY_MS = 12 * 60 * 60 * 1000;

export function usedVoice(now = Date.now()) {
  try {
    localStorage.setItem(KEY, String(now));
  } catch {}
}

export function usesVoice(now = Date.now()): boolean {
  try {
    return now - Number(localStorage.getItem(KEY) ?? 0) < LATELY_MS;
  } catch {
    return false;
  }
}
