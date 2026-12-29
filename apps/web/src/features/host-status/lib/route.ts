import type { HostEntry } from "@/shared/api";

export function routeLabel({ route, roundTrip }: Pick<HostEntry, "route" | "roundTrip">): string | null {
  if (!route) return null;
  const path = route === "direct" ? "Direct" : "Over SSH";
  return roundTrip === undefined ? path : `${path} · ${Math.max(roundTrip, 1)} ms`;
}
