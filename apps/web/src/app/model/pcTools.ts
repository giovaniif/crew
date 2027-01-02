import type { PcCall, PcOffer, PcReply } from "@/shared/api";

export type PcBridge = { hear(msg: any): boolean; close(): void };

export function pcBridge(send: (msg: object) => void, w: any = window): PcBridge {
  const emit = w.__TAURI__?.event?.emit;
  if (typeof emit !== "function") return { hear: (msg) => msg?.op === "pc.call", close: () => {} };
  const tell = (event: string, payload: unknown) => Promise.resolve(emit(event, payload)).catch(() => {});
  const offer = () => {
    const tools = w.__CREW_PC_TOOLS__;
    if (Array.isArray(tools)) send({ op: "pc.offer", tools } satisfies PcOffer);
  };
  const reply = (e: CustomEvent) => send({ ...e.detail, op: "pc.reply" } satisfies PcReply);
  w.addEventListener("crew:pc-tools", offer);
  w.addEventListener("crew:pc-reply", reply);
  tell("crew:pc-ready", null);
  return {
    hear(msg) {
      if (msg?.op !== "pc.call") return false;
      tell("crew:pc-call", msg as PcCall);
      return true;
    },
    close() {
      w.removeEventListener("crew:pc-tools", offer);
      w.removeEventListener("crew:pc-reply", reply);
    },
  };
}
