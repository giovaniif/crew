import type { Previews } from "@/shared/api";

export const tunnelUrl = (previews: Previews, port: number) => previews.url.replace("{port}", String(port));
