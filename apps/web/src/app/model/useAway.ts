import { useEffect, useState } from "react";

export const AWAY_AFTER_MS = 4_000;

export function watchAway(
  connected: boolean,
  page: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">,
  set: (away: boolean) => void,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = () => {
    clearTimeout(timer);
    set(false);
    if (!connected && page.visibilityState === "visible") timer = setTimeout(() => set(true), AWAY_AFTER_MS);
  };
  wait();
  page.addEventListener("visibilitychange", wait);
  return () => {
    clearTimeout(timer);
    page.removeEventListener("visibilitychange", wait);
  };
}

export function useAway(connected: boolean): boolean {
  const [away, setAway] = useState(false);
  useEffect(() => watchAway(connected, document, setAway), [connected]);
  return away && !connected;
}
