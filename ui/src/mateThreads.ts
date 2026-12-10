// A mate's Slack threads, nested under its row in the sidebar (design: "Mate
// chat · desktop"): every place yardd reports for an agent, newest first, and
// the route that opens that conversation.
import type { SlackPlace } from "./protocol";
import type { Route } from "./store";

/** The places whose conversation belongs to this mate, newest first. */
export function mateThreads(places: SlackPlace[] | undefined, agentId: string): SlackPlace[] {
  return (places ?? [])
    .filter((p) => p.agentId === agentId)
    .slice()
    .sort((a, b) => b.at - a.at);
}

/** "team/channel/ts" → the Slack route that opens that thread. */
export function placeRoute(place: SlackPlace): Route | null {
  const [team, channel, thread] = place.key.split("/");
  if (!team || !channel) return null;
  return { page: "slack", team, channel, ...(thread ? { thread } : {}) };
}

/** "#eng-asks · thread", or the channel's own name. */
export function placeLabel(place: SlackPlace): string {
  const [, , thread] = place.key.split("/");
  return thread ? `${place.name} · thread` : place.name;
}
