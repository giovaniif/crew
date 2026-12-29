export interface TurnResult {
  origin?: { kind?: string };
}

export function createTurns() {
  let open = false;
  let spoke = false;
  return {
    asked() {
      open = true;
      spoke = false;
    },
    works(): boolean {
      const starts = !open;
      open = true;
      spoke = true;
      return starts;
    },
    ends(result: TurnResult, ok: boolean): boolean {
      if (ok && !spoke && result.origin?.kind === "task-notification") return false;
      open = false;
      spoke = false;
      return true;
    },
  };
}
