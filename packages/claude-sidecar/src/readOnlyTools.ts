import { toolName } from "./mcp";

function isReadOnly(annotations: any): boolean {
  if (!annotations || typeof annotations !== "object") return false;
  if (annotations.destructive === true || annotations.destructiveHint === true) return false;
  return annotations.readOnly === true || annotations.readOnlyHint === true;
}

export function readOnlyToolNames(statuses: unknown): Set<string> {
  const names = new Set<string>();
  if (!Array.isArray(statuses)) return names;
  for (const s of statuses) {
    if (s?.status !== "connected" || typeof s?.name !== "string" || !Array.isArray(s?.tools)) continue;
    for (const t of s.tools) {
      if (typeof t?.name === "string" && isReadOnly(t?.annotations)) names.add(toolName(s.name, t.name));
    }
  }
  return names;
}

const REFRESH_MS = 30_000;

export function createReadOnlyTools(status: () => Promise<unknown>, now: () => number = Date.now) {
  let known = new Set<string>();
  let refreshedAt = Number.NEGATIVE_INFINITY;
  let inFlight: Promise<void> | null = null;
  const refresh = () => {
    inFlight ??= (async () => {
      known = readOnlyToolNames(await status().catch(() => []));
      refreshedAt = now();
    })().finally(() => {
      inFlight = null;
    });
    return inFlight;
  };
  return async (tool: string): Promise<boolean> => {
    if (!tool.startsWith("mcp__")) return false;
    if (inFlight) await inFlight;
    if (now() - refreshedAt >= REFRESH_MS) await refresh();
    return known.has(tool);
  };
}
