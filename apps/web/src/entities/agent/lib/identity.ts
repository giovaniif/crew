import type { Agent } from "@/shared/api";

export const agentHost = (agent: Pick<Agent, "host">): string => agent.host || "local";

export const bareId = (id: string) => id.slice(id.indexOf("~") + 1);
