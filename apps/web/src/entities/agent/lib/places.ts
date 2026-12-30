import { sessionPlace } from "@/entities/slack/@x/agent";
import { type Agent, hostOf, type SessionMeta, type SlackView } from "@/shared/api";
import { agentHost } from "./identity";
import { isTaskOf } from "./tasks";

export interface SlackSessions {
  slack: SlackView | null;
  sessions: Record<string, SessionMeta>;
}

export function activePlaces(state: SlackSessions, agent: Agent) {
  return (state.slack?.places ?? [])
    .filter((place) => {
      const session = state.sessions[place.sessionId];
      return session ? hostOf(session) === agentHost(agent) : place.sessionId.startsWith(`${agentHost(agent)}~`);
    })
    .filter((place) => place.agentId === agent.id)
    .filter((place, _, mine) => {
      const session = state.sessions[place.sessionId];
      return place === (session ? sessionPlace(mine, session) : mine.find((other) => other.sessionId === place.sessionId));
    })
    .map((place) => ({ ...place, at: Math.max(...(state.slack?.places ?? []).filter((p) => p.sessionId === place.sessionId).map((p) => p.at)) }));
}

export const hasTasks = (state: SlackSessions, agent: Agent): boolean =>
  Object.values(state.sessions).some((s) => isTaskOf(s, agent)) || activePlaces(state, agent).length > 0;
