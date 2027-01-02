export type Route =
  | { page: "new"; parent?: string }
  | { page: "hosts"; host?: string }
  | { page: "subscriptions" }
  | { page: "archivedSessions" }
  | { page: "agents" }
  | { page: "agent"; id: string }
  | { page: "agentSessions"; id: string }
  | { page: "agentEdit"; id: string }
  | { page: "settings"; section?: "voice" | "phone" }
  | { page: "computer" }
  | { page: "browser" }
  | { page: "preview"; port: number; path: string }
  | { page: "session"; id: string }
  | { page: "review"; id: string }
  | { page: "automations" }
  | { page: "connectors" }
  | { page: "slack"; team: string; channel: string; thread?: string; focus?: string; work?: string }
  | { page: "approvals" }
  | { page: "automation"; host: string; id: string };

export const inSettings = (route: Route) => route.page === "settings" || route.page === "hosts" || route.page === "subscriptions";

export function routeHash(route: Route): string {
  switch (route.page) {
    case "new":
      return route.parent ? `#/new/${encodeURIComponent(route.parent)}` : "#/";
    case "session":
      return `#/s/${encodeURIComponent(route.id)}`;
    case "review":
      return `#/s/${encodeURIComponent(route.id)}/review`;
    case "agents":
      return "#/agents";
    case "agent":
      return `#/agents/${encodeURIComponent(route.id)}`;
    case "agentSessions":
      return `#/agents/${encodeURIComponent(route.id)}/sessions`;
    case "agentEdit":
      return `#/agents/${encodeURIComponent(route.id)}/edit`;
    case "hosts":
      return `#/hosts${route.host ? `?host=${encodeURIComponent(route.host)}` : ""}`;
    case "subscriptions":
      return "#/subscriptions";
    case "archivedSessions":
      return "#/sessions/archived";
    case "settings":
      return route.section ? `#/settings/${route.section}` : "#/settings";
    case "preview":
      return `#/preview/${route.port}${route.path}`;
    case "computer":
      return "#/computer";
    case "browser":
      return "#/browser";
    case "automations":
      return "#/automations";
    case "connectors":
      return "#/connectors";
    case "approvals":
      return "#/approvals";
    case "slack": {
      const query = new URLSearchParams();
      if (route.thread) query.set("thread", route.thread);
      if (route.focus) query.set("focus", route.focus);
      if (route.work) query.set("work", route.work);
      return `#/slack/${encodeURIComponent(route.team)}/${encodeURIComponent(route.channel)}${query.size ? `?${query}` : ""}`;
    }
    case "automation":
      return `#/automations/${encodeURIComponent(route.host)}/${encodeURIComponent(route.id)}`;
    default:
      return "#/";
  }
}

export function parseHash(hash: string): Route {
  try {
    const child = /^#\/new\/([^/]+)$/.exec(hash);
    if (child) return { page: "new", parent: decodeURIComponent(child[1]) };
    const r = /^#\/s\/([^/]+)\/review$/.exec(hash);
    if (r) return { page: "review", id: decodeURIComponent(r[1]) };
    const s = /^#\/s\/(.+)$/.exec(hash);
    if (s) return { page: "session", id: decodeURIComponent(s[1]) };
    const e = /^#\/agents\/([^/]+)\/edit$/.exec(hash);
    if (e) return { page: "agentEdit", id: decodeURIComponent(e[1]) };
    const sessions = /^#\/agents\/([^/]+)\/sessions$/.exec(hash);
    if (sessions) return { page: "agentSessions", id: decodeURIComponent(sessions[1]) };
    const g = /^#\/agents\/([^/]+)$/.exec(hash);
    if (g) return { page: "agent", id: decodeURIComponent(g[1]) };
    const k = /^#\/slack\/([^/?]+)\/([^/?]+)(?:\?(.*))?$/.exec(hash);
    if (k) {
      const query = new URLSearchParams(k[3]);
      const thread = query.get("thread");
      const focus = query.get("focus");
      const work = query.get("work");
      return {
        page: "slack",
        team: decodeURIComponent(k[1]),
        channel: decodeURIComponent(k[2]),
        ...(thread ? { thread } : {}),
        ...(focus ? { focus } : {}),
        ...(work ? { work } : {}),
      };
    }
    const a = /^#\/automations\/([^/]+)\/([^/]+)$/.exec(hash);
    if (a) return { page: "automation", host: decodeURIComponent(a[1]), id: decodeURIComponent(a[2]) };
  } catch {
    return { page: "new" };
  }
  if (hash.startsWith("#/hosts?")) {
    const query = new URLSearchParams(hash.slice("#/hosts?".length));
    const host = query.get("host");
    if (query.get("tab") === "engines") return { page: "subscriptions" };
    return { page: "hosts", ...(host ? { host } : {}) };
  }
  if (hash === "#/approvals") return { page: "approvals" };
  if (hash === "#/subscriptions") return { page: "subscriptions" };
  if (hash === "#/sessions/archived") return { page: "archivedSessions" };
  if (hash === "#/agents" || hash === "#/assistant") return { page: "agents" };
  if (hash === "#/automations") return { page: "automations" };
  if (hash === "#/settings") return { page: "settings" };
  if (hash === "#/settings/voice") return { page: "settings", section: "voice" };
  if (hash === "#/settings/phone") return { page: "settings", section: "phone" };
  if (hash === "#/computer") return { page: "computer" };
  if (hash === "#/browser") return { page: "browser" };
  const preview = /^#\/preview\/(\d{4,5})(\/.*)?$/.exec(hash);
  if (preview) return { page: "preview", port: Number(preview[1]), path: preview[2] ?? "/" };
  if (hash === "#/connectors" || hash === "#/settings/connectors") return { page: "connectors" };
  return hash === "#/hosts" ? { page: "hosts" } : { page: "new" };
}
