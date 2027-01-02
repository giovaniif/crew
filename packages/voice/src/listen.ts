import { type Hearing, openGate, openHearing } from "./engine";
import { fromPcm, onLines, tell } from "./lines";
import { Listener } from "./listener";

export function inTurn(hearing: Hearing): Hearing {
  let last: Promise<unknown> = Promise.resolve();
  return {
    decode(samples) {
      const next = last.then(() => hearing.decode(samples));
      last = next.catch(() => {});
      return next;
    },
  };
}

export function listen(dir: string) {
  const hearing = inTurn(openHearing(dir));
  const open = new Map<string, Listener>();
  onLines((message) => {
    const id = String(message?.id ?? "");
    const listener = open.get(id);
    switch (message?.op) {
      case "start":
        listener?.cancel();
        open.set(
          id,
          new Listener(hearing, openGate(dir), (heard) => {
            if (heard.kind === "done") open.delete(id);
            tell({ id, ...heard });
          }),
        );
        return;
      case "audio":
        listener?.push(fromPcm(String(message.data ?? "")));
        return;
      case "stop":
        listener?.stop();
        return;
      case "cancel":
        listener?.cancel();
        open.delete(id);
        return;
    }
  });
  tell({ kind: "ready" });
}
