const BLOCKS = new Set(["Bash", "Agent", "Task"]);

export const FREE_AFTER_MS = 3_000;

export function createForeground(background: (toolUseId: string) => Promise<boolean>, after = FREE_AFTER_MS) {
  const running = new Map<string, number>();
  const freed = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const move = async () => {
    timer = undefined;
    for (const [id, since] of [...running]) {
      if (Date.now() - since < after) continue;
      running.delete(id);
      freed.add(id);
      const moved = await background(id).catch(() => false);
      if (!moved) freed.delete(id);
    }
    if (running.size) wait();
  };
  const wait = () => {
    clearTimeout(timer);
    const next = Math.min(...running.values()) + after - Date.now();
    timer = setTimeout(move, Math.max(0, next));
  };

  return {
    started(block: { id: string; name: string; input?: any }) {
      if (BLOCKS.has(block.name) && block.input?.run_in_background !== true) running.set(block.id, Date.now());
    },
    completed(id: string) {
      running.delete(id);
      if (!running.size) clearTimeout(timer);
    },
    free() {
      if (running.size) wait();
    },
    settled(id: string | undefined) {
      if (id) freed.delete(id);
    },
    live(tasks: unknown) {
      if (Array.isArray(tasks) && tasks.length === 0) freed.clear();
    },
    ended() {
      running.clear();
      clearTimeout(timer);
    },
    holds: () => freed.size > 0,
  };
}
