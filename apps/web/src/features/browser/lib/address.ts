export interface Target {
  port: number;
  path: string;
}

export function tunnelOrigin(template: string, port: number): string {
  return new URL(template.replace("{port}", String(port))).origin;
}

export function parseTarget(input: string, template: string): Target | null {
  const text = input.trim();
  const typed = /^(?:https?:\/\/)?(?:(?:localhost|127\.0\.0\.1):)?(\d{4,5})([/?#].*)?$/.exec(text);
  if (typed) {
    const rest = typed[2] ?? "/";
    return { port: Number(typed[1]), path: rest.startsWith("/") ? rest : `/${rest}` };
  }
  const [before, after] = template.split("{port}");
  if (after === undefined || !text.startsWith(before)) return null;
  const tunnel = /^(\d{4,5})(.*)$/.exec(text.slice(before.length));
  if (!tunnel?.[2].startsWith(after)) return null;
  const rest = tunnel[2].slice(after.length);
  return { port: Number(tunnel[1]), path: rest.startsWith("/") ? rest : `/${rest}` };
}

export function localAddress(url: string, port: number): string {
  const { pathname, search, hash } = new URL(url);
  return `localhost:${port}${pathname}${search}${hash}`;
}

export function webAddress(input: string, search = "https://www.google.com/search?q="): string {
  const text = input.trim();
  if (/^https?:\/\//i.test(text)) return text;
  if (/^\d{4,5}([/?#].*)?$/.test(text)) return `http://localhost:${text}`;
  if (/^(localhost|127\.0\.0\.1)(:\d+)?([/?#].*)?$/i.test(text)) return `http://${text}`;
  if (/^[^\s/]+\.[^\s/.]{2,}(:\d+)?([/?#]\S*)?$/.test(text)) return `https://${text}`;
  return `${search}${encodeURIComponent(text)}`;
}

export function localTarget(url: string): Target | null {
  const { hostname, port, pathname, search, hash } = new URL(url);
  if (!["localhost", "127.0.0.1"].includes(hostname) || !port) return null;
  return { port: Number(port), path: `${pathname}${search}${hash}` };
}
