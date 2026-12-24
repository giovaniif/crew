import { COMPUTER_SERVER, connectorOn } from "@/entities/connector";
import type { State } from "@/entities/yard";
import { type Agent, hostOf, type SessionMeta } from "@/shared/api";

function connectorsOf(meta: SessionMeta, state: State, agent?: Agent): string[] | null | "every" {
  if (agent) return agent.mcp ?? null;
  if (!meta.automation) return "every";
  return state.automations.local?.find((automation) => automation.id === meta.automation)?.mcp ?? null;
}

export function computerFor(meta: SessionMeta, state: State, agent?: Agent): boolean {
  if (hostOf(meta) !== "local" || meta.slackAccess || state.engines.local?.computer?.missing.length !== 0) return false;
  const connectors = connectorsOf(meta, state, agent);
  return connectors === "every" || connectorOn(connectors, COMPUTER_SERVER);
}
