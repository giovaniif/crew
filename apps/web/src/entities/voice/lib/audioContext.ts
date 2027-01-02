let shared: AudioContext | null = null;

export function sharedContext(): AudioContext | null {
  if (shared && shared.state !== "closed") return shared;
  try {
    const Ctx = (window as any).AudioContext ?? (window as any).webkitAudioContext;
    shared = Ctx ? (new Ctx() as AudioContext) : null;
  } catch {
    shared = null;
  }
  return shared;
}

export function resumeShared() {
  const ctx = sharedContext();
  if (!ctx || ctx.state === "running") return;
  try {
    void ctx.resume().catch(() => {});
  } catch {}
}

export function wakeOnTouch(): () => void {
  const wake = () => resumeShared();
  document.addEventListener("pointerdown", wake, true);
  document.addEventListener("keydown", wake, true);
  return () => {
    document.removeEventListener("pointerdown", wake, true);
    document.removeEventListener("keydown", wake, true);
  };
}

export function chime() {
  const ctx = sharedContext();
  if (!ctx) return;
  try {
    [660, 880].forEach((pitch, i) => {
      const at = ctx.currentTime + 0.02 + i * 0.09;
      const tone = ctx.createOscillator();
      const gain = ctx.createGain();
      tone.frequency.value = pitch;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.08, at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.14);
      tone.connect(gain).connect(ctx.destination);
      tone.start(at);
      tone.stop(at + 0.15);
    });
  } catch {}
}
