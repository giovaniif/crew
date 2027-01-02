const KEY = "yard.voice.used";
const LATELY_MS = 12 * 60 * 60 * 1000;

export function usedVoice(now = Date.now()) {
  try {
    localStorage.setItem(KEY, String(now));
  } catch {}
}

export function usesVoice(now = Date.now()): boolean {
  try {
    const since = now - Number(localStorage.getItem(KEY) ?? 0);
    return since >= 0 && since < LATELY_MS;
  } catch {
    return false;
  }
}
