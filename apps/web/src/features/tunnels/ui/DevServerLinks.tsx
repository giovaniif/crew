import type { Previews } from "@/shared/api";
import { portsOf } from "@/shared/lib";
import { Icon, OUT } from "@/shared/ui";
import { tunnelUrl } from "../lib/tunnelUrl";

export function DevServerLinks({ sessionId, previews }: { sessionId: string; previews: Previews | null }) {
  if (!previews) return null;
  return portsOf(previews, sessionId).map((port) => (
    <a
      key={port}
      className="dev-server"
      href={tunnelUrl(previews, port)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open the dev server on port ${port}`}
      title={`Open localhost:${port} of the Crew server in this browser`}
    >
      <span className="dot dot-running" aria-hidden="true" />:{port} <Icon d={OUT} size={11} />
    </a>
  ));
}
