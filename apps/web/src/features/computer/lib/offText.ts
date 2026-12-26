const LOST = "The connection dropped while you were in control. Your agents can see and use the computer again.";

export function offText(reason: string, hadControl: boolean): string {
  if (hadControl) return reason ? `${LOST} (${reason})` : LOST;
  return reason || "The computer disconnected.";
}
