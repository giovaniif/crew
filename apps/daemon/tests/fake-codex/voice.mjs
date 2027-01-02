import { mkdirSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

const WORDS = (process.env.YARD_FAKE_WORDS || "TEST-live words").split(" ");
const LOUD = 800;
const loud = (pcm) => {
  for (let i = 0; i + 1 < pcm.length; i += 2) if (Math.abs(pcm.readInt16LE(i)) > LOUD) return true;
  return false;
};

function listen(out) {
  const open = new Map();
  const settle = (id, s) => {
    if (!s.spoken) return;
    out({ id, kind: "final", segment: s.segment++, text: WORDS.join(" ") });
    s.spoken = 0;
  };
  return (m) => {
    const s = open.get(m.id);
    if (m.op === "start") open.set(m.id, { segment: 0, spoken: 0, quiet: 0 });
    if (m.op === "cancel") open.delete(m.id);
    if (!s) return;
    if (m.op === "audio") {
      const pcm = Buffer.from(m.data, "base64");
      const ms = pcm.length / 32;
      if (loud(pcm)) {
        s.spoken += ms;
        s.quiet = 0;
        out({ id: m.id, kind: "partial", segment: s.segment, text: WORDS.slice(0, Math.max(1, Math.min(WORDS.length, Math.floor(s.spoken / 300)))).join(" ") });
      } else if ((s.quiet += ms) >= 800) settle(m.id, s);
    }
    if (m.op === "stop") {
      settle(m.id, s);
      open.delete(m.id);
      out({ id: m.id, kind: "done" });
    }
  };
}

function speak(out) {
  return (m) => {
    if (m.op !== "speak") return;
    if (m.text.includes("TEST-mute")) return out({ id: m.id, kind: "error", message: "no voice" });
    const samples = Buffer.alloc(24_000 * 2 * 0.2);
    for (let i = 0; i < samples.length / 2; i++) samples.writeInt16LE(Math.round(Math.sin(i / 10) * 600), i * 2);
    out({ id: m.id, kind: "audio", rate: 24_000, data: samples.toString("base64"), text: m.text, language: m.language, voice: m.voice });
    out({ id: m.id, kind: "spoken" });
  };
}

export async function scriptedVoice(mode, dir, out) {
  if (mode === "install") {
    for (const received of [1, 2, 3]) {
      out({ kind: "progress", received, total: 4 });
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    if (process.env.YARD_VOICE_URL === "broken") {
      out({ kind: "error", message: "the download is damaged. Try again." });
      process.exit(1);
    }
    mkdirSync(dir, { recursive: true });
    writeFileSync(`${dir}/ready`, "1");
    process.exit(0);
  }
  const hear = mode === "listen" ? listen(out) : speak(out);
  out({ kind: "ready" });
  for await (const line of createInterface({ input: process.stdin })) hear(JSON.parse(line));
  process.exit(0);
}
