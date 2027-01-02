import { type Gate, type Hearing, openGate, openHearing } from "./engine";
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
  const open = new Map<string, { listener: Listener; gate: Gate }>();
  const spare: Gate[] = [];
  const close = (id: string) => {
    const line = open.get(id);
    if (!line) return;
    line.listener.cancel();
    open.delete(id);
    line.gate.reset();
    spare.push(line.gate);
  };
  onLines((message) => {
    const id = String(message?.id ?? "");
    const listener = open.get(id)?.listener;
    switch (message?.op) {
      case "start": {
        close(id);
        const gate = spare.pop() ?? openGate(dir);
        const made = new Listener(hearing, gate, (heard) => {
          if (heard.kind === "done" || heard.kind === "error") close(id);
          tell({ id, ...heard });
        });
        open.set(id, { listener: made, gate });
        return;
      }
      case "audio":
        listener?.push(fromPcm(String(message.data ?? "")));
        return;
      case "stop":
        listener?.stop();
        return;
      case "cancel":
        close(id);
        return;
    }
  });
  tell({ kind: "ready" });
}
