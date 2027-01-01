import { COMPUTER_SERVER, connectorOn } from "@/entities/connector";
import type { State } from "@/entities/yard";
import { type Agent, hostOf, type SessionMeta } from "@/shared/api";
import { hasComputer } from "./computerPlace";

function connectorsOf(meta: SessionMeta, state: State, agent?: Agent): string[] | null | "every" {
  if (agent) return agent.mcp ?? null;
  if (!meta.automation) return "every";
  return state.automations[hostOf(meta)]?.find((automation) => automation.id === meta.automation)?.mcp ?? null;
}

export function computerFor(meta: SessionMeta, state: State, agent?: Agent): boolean {
  if (meta.slackAccess || !hasComputer(state, hostOf(meta))) return false;
  const connectors = connectorsOf(meta, state, agent);
  return connectors === "every" || connectorOn(connectors, COMPUTER_SERVER);
}
