import type { MessageOrigin, SessionMeta, SlackPlace } from "@/shared/api";
import { isSlack } from "./slack";

export function sessionPlace(places: SlackPlace[] | undefined, session: SessionMeta): SlackPlace | undefined {
  const own = (places ?? []).filter((place) => place.sessionId === session.id);
  return own.find((place) => place.key === session.slackPlace) ?? own[0];
}

export interface JoinedMessage {
  key: string;
  why: string;
}

export function joinedMessage(origin: MessageOrigin | undefined, session: SessionMeta): JoinedMessage | null {
  if (!isSlack(origin) || !origin.joined || !origin.placeKey || !session.morePlaces?.includes(origin.placeKey)) return null;
  return { key: origin.placeKey, why: origin.joined };
}

const channelOf = (key: string) => key.slice(0, key.lastIndexOf("/"));

export function moveTargets(places: SlackPlace[], sessions: Record<string, SessionMeta>, from: string, key: string): SlackPlace[] {
  return places
    .filter((place) => place.sessionId !== from && channelOf(place.key) === channelOf(key))
    .filter((place) => sessions[place.sessionId] && !sessions[place.sessionId].archived)
    .sort((a, b) => b.at - a.at)
    .slice(0, 10);
}
