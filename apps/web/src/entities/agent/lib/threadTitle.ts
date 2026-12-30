import { plainSlack } from "@/entities/slack/@x/agent";
import type { SlackPlace } from "@/shared/api";

export function threadTitle(place: Pick<SlackPlace, "name" | "key">) {
  const separator = " · thread · ";
  const split = place.name.indexOf(separator);
  if (split > 0 && place.key.split("/")[2]) {
    const topic = place.name.slice(split + separator.length).trim();
    if (topic) {
      return { subject: plainSlack(topic), channel: place.name.slice(0, split) };
    }
  }
  return { subject: place.name, channel: null };
}
