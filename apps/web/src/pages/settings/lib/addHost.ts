export const HOST_NAME_LIMIT = 40;

export const isAddress = (dest: string): boolean => /^(https?|wss?):\/\//i.test(dest.trim());

export function nameFromDestination(dest: string): string {
  if (isAddress(dest)) return nameFromAddress(dest.trim());
  const host = dest.trim().replace(/^.*@/, "");
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return host;
  if (host.includes(":") && /^\[?[0-9a-f:.]+\]?$/i.test(host)) return host.replace(/^\[|\]$/g, "");
  return host.split(".")[0] ?? "";
}

function nameFromAddress(address: string): string {
  try {
    const { hostname } = new URL(address);
    return hostname.includes("%") ? "" : nameFromDestination(hostname);
  } catch {
    return "";
  }
}
