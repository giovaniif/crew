import { hostOnline, type State } from "@/entities/yard";

export type ComputerPlace =
  { kind: "ready"; host: string; hosts: string[] } | { kind: "setup"; hosts: string[] } | { kind: "needs-linux"; offline: string[] } | { kind: "looking" };

export const hasComputer = (state: State, host: string): boolean => state.engines[host]?.computer?.missing.length === 0;

function runsLinux(state: State, host: string): boolean {
  const system = state.engines[host]?.computer?.system;
  return system ? system === "linux" : host !== "local";
}

export function computerPlace(state: State, shown: string | null): ComputerPlace {
  const all = ["local", ...state.hosts.map((h) => h.id)];
  const online = all.filter((host) => hostOnline(state, host));
  const hosts = all.filter((host) => hasComputer(state, host) && (host === shown || online.includes(host)));
  if (hosts.length) return { kind: "ready", host: shown && hosts.includes(shown) ? shown : hosts[0], hosts };
  if (!state.connected || online.some((host) => !state.engines[host])) return { kind: "looking" };
  const linux = online.filter((host) => runsLinux(state, host));
  return linux.length ? { kind: "setup", hosts: linux } : { kind: "needs-linux", offline: all.filter((host) => !online.includes(host)) };
}
