import { type RefObject, useEffect, useRef } from "react";
import { tellNative } from "../lib/native";

const left = new Map<string, string>();
let holder = "";

export const leftAt = (sessionId: string) => left.get(sessionId) ?? "";

const ACROSS = [0, 0.25, 0.5, 0.75, 1];
const INSET = 12;

function covered(slot: Element, box: DOMRect): boolean {
  return ACROSS.some((across) =>
    ACROSS.some((down) => {
      const x = box.left + INSET + across * (box.width - 2 * INSET);
      const y = box.top + INSET + down * (box.height - 2 * INSET);
      return !slot.contains(document.elementFromPoint(x, y));
    }),
  );
}

export function useNativePlace(slot: RefObject<HTMLDivElement | null>, sessionId: string, url: string, shown: boolean) {
  const sent = useRef("");
  useEffect(() => {
    if (url) left.set(sessionId, url);
    const place = () => {
      const box = slot.current?.getBoundingClientRect();
      const visible = shown && !!url && !!box && box.width > 20 && box.height > 20 && !!slot.current && !covered(slot.current, box);
      const next = visible ? JSON.stringify([box.x, box.y, box.width, box.height]) : "";
      if (next === sent.current) return;
      sent.current = next;
      if (!visible) return tellNative("hide");
      tellNative("show", { url, x: box.x, y: box.y, width: box.width, height: box.height });
      if (holder && holder !== sessionId) tellNative("go", { url });
      holder = sessionId;
    };
    place();
    const timer = setInterval(place, 150);
    return () => clearInterval(timer);
  }, [slot, sessionId, url, shown]);
  useEffect(
    () => () => {
      sent.current = "";
      tellNative("hide");
    },
    [],
  );
}
