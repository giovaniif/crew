// Runtime switch for comparing the Cloudflare-style tool-calling UI against
// the TanStack AI (`@tanstack/ai-react/ui`) implementation side by side.
export type ToolUiMode = "cloudflare" | "tanstack";

export function readToolUiMode(): ToolUiMode {
  if (typeof window === "undefined") return "cloudflare";
  try {
    const search = new URLSearchParams(window.location.search).get("toolUi");
    if (search === "tanstack" || search === "cloudflare") return search;
    const hashQuery = window.location.hash.split("?")[1];
    if (hashQuery) {
      const fromHash = new URLSearchParams(hashQuery).get("toolUi");
      if (fromHash === "tanstack" || fromHash === "cloudflare") return fromHash;
    }
    const stored = window.localStorage?.getItem("yard.toolUi");
    if (stored === "tanstack") return "tanstack";
  } catch {
    // Ignore restricted storage or malformed URLs.
  }
  return "cloudflare";
}
