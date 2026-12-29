import { useEffect, useRef, useState } from "react";
import { mentionedIds, watchedNotice } from "@/entities/slack";
import type { Actions } from "@/entities/yard";
import type { Item } from "@/shared/api";

function slackTextsOf(item: Item): string[] {
  if (item.kind === "assistant") return [item.text];
  if (item.kind !== "user" || item.origin?.kind !== "slack") return [];
  return item.origin.watched ? (watchedNotice(item.text)?.messages.map((m) => m.text) ?? []) : [item.text];
}

function slackMentionIds(texts: string[], flat: boolean): string[] {
  return texts.flatMap((t) => mentionedIds(t, flat));
}

const ASK_AGAIN_MS = 60_000;

export function useSlackNames(items: Item[], agentId: string | undefined, actions: Actions): Record<string, string> {
  const [names, setNames] = useState<Record<string, string>>({});
  const asked = useRef(new Map<string, number>());
  useEffect(() => {
    const now = Date.now();
    const ids = items
      .flatMap((item) => slackMentionIds(slackTextsOf(item), item.kind === "user" && item.origin?.kind === "slack" && !!item.origin.watched))
      .filter((id) => now - (asked.current.get(id) ?? 0) > ASK_AGAIN_MS);
    if (!ids.length) return;
    for (const id of ids) asked.current.set(id, now);
    void actions.slackNames([...new Set(ids)], agentId).then((found) => {
      for (const id of Object.keys(found)) asked.current.set(id, Number.POSITIVE_INFINITY);
      if (Object.keys(found).length) setNames((known) => ({ ...known, ...found }));
    });
  }, [items, agentId, actions]);
  return names;
}
