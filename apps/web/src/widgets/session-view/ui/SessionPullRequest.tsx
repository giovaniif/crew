import { useEffect } from "react";
import { prLink } from "@/entities/pull-request";
import type { PrResult } from "@/shared/api";

export const openPullRequest = (pr?: PrResult) => (pr && "number" in pr && prLink(pr.url) ? pr : null);

export function SessionPullRequest({
  sessionId,
  online,
  busy,
  pr,
  load,
}: {
  sessionId: string;
  online: boolean;
  busy: boolean;
  pr?: PrResult;
  load(id: string): void;
}) {
  useEffect(() => {
    if (!online || busy) return;
    load(sessionId);
    const timer = setInterval(() => load(sessionId), 60_000);
    return () => clearInterval(timer);
  }, [sessionId, online, busy, load]);
  const found = openPullRequest(pr);
  if (!found) return null;
  return (
    <a className="session-pr-link" href={found.url} target="_blank" rel="noopener noreferrer" aria-label={`Pull request #${found.number}`} title={found.title}>
      PR #{found.number}
    </a>
  );
}
