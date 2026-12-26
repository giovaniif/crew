import type { Previews, Tunnel } from "@/shared/api";

const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d+)(?=[/?#]|$)/i;

export function previewHref(url: string | null | undefined, href: string): string | null {
  const m = LOCAL.exec(href);
  if (!url || !m || Number(m[2]) < 1024 || Number(m[2]) > 65535) return null;
  const rest = href.slice(m[0].length);
  return url.replace("{port}", String(Number(m[2]))) + (rest.startsWith("/") ? rest : `/${rest}`);
}

export function opensItself(previews: Previews | null, port: number): boolean {
  const tunnel = previews?.ports.find((p) => p.port === port);
  return !!tunnel && !tunnel.closed && (tunnel.open || tunnel.running);
}

export const tunnelsOf = (previews: Previews | null): Tunnel[] => (previews?.ports ?? []).filter((p) => p.running || p.open);
