import { type RefObject, useEffect, useRef } from "react";
import { tellNative } from "../lib/native";

const left = new Map<string, string>();
let holder = "";

export const leftAt = (sessionId: string) => left.get(sessionId) ?? "";

function covered(slot: Element, box: DOMRect): boolean {
  const xs = [box.left + 8, box.left + box.width / 2, box.right - 8];
  const ys = [box.top + 8, box.top + box.height / 2, box.bottom - 8];
  return xs.some((x) => ys.some((y) => !slot.contains(document.elementFromPoint(x, y))));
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
