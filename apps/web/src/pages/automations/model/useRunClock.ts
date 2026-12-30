import { useEffect, useMemo, useState } from "react";
import type { SessionMeta } from "@/shared/api";

const live = (s: SessionMeta) => s.status === "running" || s.status === "needs_approval" || s.status === "queued";

export function useRunClock(sessions: Record<string, SessionMeta>): number {
  const working = useMemo(() => Object.values(sessions).some((s) => !!s.automation && live(s)), [sessions]);
  const every = working ? 1000 : 15_000;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}
