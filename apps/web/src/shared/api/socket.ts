export function socketUrl(): string {
  const override = (import.meta as any).env?.VITE_YARD_WS as string | undefined;
  if (override) return override;
  return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;
}

export const screenUrl = (host: string, control: boolean) =>
  socketUrl().replace(/\/ws$/, `/computer/screen?host=${encodeURIComponent(host)}${control ? "&control=true" : ""}`);
