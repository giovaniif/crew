import type { GrabbedElement } from "@/shared/api";

export type NativeNews =
  | { type: "at"; url: string }
  | { type: "grabbed"; element: GrabbedElement }
  | { type: "cancelled" }
  | { type: "shot"; dataUrl: string }
  | { type: "imported"; count: number }
  | { type: "error"; message: string };

type Emit = (event: string, payload: unknown) => unknown;

const emitter = (): Emit | undefined => {
  const page = globalThis as { __CREW_BROWSER__?: boolean; __TAURI__?: { event?: { emit?: Emit } } };
  return page.__CREW_BROWSER__ ? page.__TAURI__?.event?.emit : undefined;
};

export const hasNativeBrowser = () => !!emitter();

export function tellNative(op: string, more: object = {}) {
  emitter()?.("crew:browser", { op, ...more });
}

export function hearNative(listener: (news: NativeNews) => void): () => void {
  const hear = (e: Event) => listener((e as CustomEvent<NativeNews>).detail);
  window.addEventListener("crew:browser", hear);
  return () => window.removeEventListener("crew:browser", hear);
}
