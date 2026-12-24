import { toolName } from "./mcp";

export function readOnlyToolNames(statuses: unknown): Set<string> {
  const names = new Set<string>();
  if (!Array.isArray(statuses)) return names;
  for (const s of statuses) {
    if (s?.status !== "connected" || typeof s?.name !== "string" || !Array.isArray(s?.tools)) continue;
    for (const t of s.tools) {
      if (typeof t?.name === "string" && t?.annotations?.readOnly === true && t?.annotations?.destructive !== true) names.add(toolName(s.name, t.name));
    }
  }
  return names;
}

const REFRESH_MS = 30_000;

export function createReadOnlyTools(status: () => Promise<unknown>) {
  let known = new Set<string>();
  let refreshedAt = 0;
  return async (tool: string): Promise<boolean> => {
    if (!tool.startsWith("mcp__")) return false;
    if (known.has(tool)) return true;
    if (Date.now() - refreshedAt < REFRESH_MS) return false;
    refreshedAt = Date.now();
    known = readOnlyToolNames(await status().catch(() => []));
    return known.has(tool);
  };
}
