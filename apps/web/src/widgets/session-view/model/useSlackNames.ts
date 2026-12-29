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
const MAX_ASKS = 5;

export function useSlackNames(items: Item[], agentId: string | undefined, actions: Actions): Record<string, string> {
  const [names, setNames] = useState<Record<string, string>>({});
  const [round, setRound] = useState(0);
  const asked = useRef(new Set<string>());
  const asks = useRef(new Map<string, number>());
  const retries = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const pending = retries.current;
    return () => {
      for (const timer of pending) clearTimeout(timer);
      pending.clear();
    };
  }, []);
  useEffect(() => {
    const found = items.flatMap((item) => slackMentionIds(slackTextsOf(item), item.kind === "user" && item.origin?.kind === "slack" && !!item.origin.watched));
    const ids = [...new Set(found)].filter((id) => !asked.current.has(id));
    if (!ids.length) return;
    for (const id of ids) {
      asked.current.add(id);
      asks.current.set(id, (asks.current.get(id) ?? 0) + 1);
    }
    void actions.slackNames(ids, agentId).then((named) => {
      if (Object.keys(named).length) setNames((known) => ({ ...known, ...named }));
      const again = ids.filter((id) => !named[id] && (asks.current.get(id) ?? 0) < MAX_ASKS);
      if (!again.length) return;
      const timer = setTimeout(() => {
        retries.current.delete(timer);
        for (const id of again) asked.current.delete(id);
        setRound((n) => n + 1);
      }, ASK_AGAIN_MS);
      retries.current.add(timer);
    });
  }, [items, agentId, actions, round]);
  return names;
}
