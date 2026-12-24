// Dev servers on the machine Crew runs on. An agent says "localhost:5173",
// which there is its own machine; the reader's browser needs yardd's address
// for that port (preview.rs).

export interface Previews {
  /** `https://crew-{port}.example.com` */
  url: string;
  ports: { port: number; sessions: string[] }[];
}

const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d+)(?=[/?#]|$)/i;

/** A `localhost` address of the server as one this browser can open, or null
 *  when it is something else or this Crew serves no previews. */
export function previewHref(url: string | null | undefined, href: string): string | null {
  const m = LOCAL.exec(href);
  if (!url || !m || Number(m[2]) < 1024 || Number(m[2]) > 65535) return null;
  const rest = href.slice(m[0].length);
  return url.replace("{port}", String(Number(m[2]))) + (rest.startsWith("/") ? rest : `/${rest}`);
}

/** On the machine itself, `localhost` already works. */
export const previewsHere = (previews: Previews | null, hostname: string): Previews | null =>
  ["localhost", "127.0.0.1", "[::1]", "tauri.localhost"].includes(hostname) ? null : previews;

export const portsOf = (previews: Previews | null, sessionId: string): number[] =>
  (previews?.ports ?? []).filter((p) => p.sessions.includes(sessionId)).map((p) => p.port);
