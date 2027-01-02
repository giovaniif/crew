import { expect, test } from "bun:test";
import type { Item, VoiceLive } from "@/shared/api";
import { Transcript } from "./liveRecognition";
import { base64ToPcm, Downsampler, pcmToBase64 } from "./pcm";
import { phrasesFor } from "./phrases";
import { readingChunks } from "./reader";
import { CREW_VOICES, crewVoice } from "./readingVoice";
import { settledPart, unsaid, VOICE_OFF, type VoiceInput, type VoiceMode, voiceSaying, voiceStep } from "./voice";

const user = (key: string): Item => ({ kind: "user", key, text: "hi" }) as Item;
const answer = (key: string, text: string, streaming = false): Item => ({ kind: "assistant", key, itemId: key, text, streaming });

test("speech is sampled down without losing or repeating any between blocks", () => {
  for (const rate of [48_000, 44_100, 16_000]) {
    const down = new Downsampler(rate);
    let out = 0;
    for (let i = 0; i < 100; i++) out += down.push(new Float32Array(441).fill(0.5)).length;
    expect(Math.abs(out - (44_100 * 16_000) / rate)).toBeLessThan(4);
  }
  const down = new Downsampler(48_000);
  const all = [...down.push(new Float32Array([0, 0, 0, 0.3])), ...down.push(new Float32Array([0.3, 0.3]))];
  expect(all.map((s) => Math.round(s * 10) / 10)).toEqual([0, 0.3]);
});

test("audio survives the trip as base64 samples", () => {
  const back = base64ToPcm(pcmToBase64(new Float32Array([0, 0.5, -0.5, 3])));
  expect(Array.from(back, (s) => Math.round(s * 100) / 100)).toEqual([0, 0.5, -0.5, 1]);
});

test("a stretch's words are replaced while it is spoken and kept once it settles", () => {
  const heard = new Transcript();
  const say = (kind: "partial" | "final", segment: number, text: string) => heard.hear({ op: "voice.live", id: "a", kind, segment, text } as VoiceLive);
  say("partial", 0, "roda os");
  say("partial", 0, "roda os testes");
  say("final", 0, "Roda os testes.");
  say("partial", 1, "depois");
  expect(heard.results().map((r) => [r[0]!.transcript, r.isFinal])).toEqual([
    ["Roda os testes.", true],
    ["depois", false],
  ]);
  expect(heard.hear({ op: "voice.live", id: "a", kind: "speech", on: true })).toBe(false);
});

test("only whole sentences of an answer being written are read", () => {
  expect(settledPart("Achei o erro. Ele est").trim()).toBe("Achei o erro.");
  expect(settledPart("Achei o")).toBe("");
  expect(settledPart("Veja a versão 0.4").trim()).toBe("");
  expect(settledPart("Use `a. b` aqui").trim()).toBe("");
  expect(settledPart("Pronto.\n\n```ts\nconst a = 1. \n").trim()).toBe("Pronto.");
  expect(settledPart("Pronto.\n\n| a | b |\n|---|").trim()).toBe("Pronto.");
  expect(settledPart("- primeiro\n- segun").trim()).toBe("- primeiro");
});

test("what is read while an answer is written is always the start of the whole answer", () => {
  const whole =
    "Achei **três** problemas: o modelo, a voz e a fila.\n\n- O modelo recarregava\n- A voz `say` esperava o fim. Sempre.\n\n```ts\nconst a = 1;\n```\n\nCorrigi tudo. Veja [o PR](https://x.y/1).\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nQuer que eu publique?";
  const pt = phrasesFor("pt");
  const end = voiceSaying([user("u"), answer("a", whole)], pt).text;
  let said = "";
  let steps = 0;
  for (let i = 1; i <= whole.length; i++) {
    const { text } = voiceSaying([user("u"), answer("a", whole.slice(0, i), true)], pt);
    expect(end.startsWith(text)).toBe(true);
    if (text !== said) steps++;
    said = text;
  }
  expect(steps).toBeGreaterThan(5);
  expect(end).toContain("O código está na tela.");
  expect(end).toContain("A tabela está na tela.");
});

test("every message of the turn is read, earlier turns are not", () => {
  const items = [user("u1"), answer("a", "Old."), user("u2"), answer("b", "Vou olhar."), answer("c", "Pronto")];
  expect(voiceSaying(items)).toEqual({ turn: "u2", text: "Vou olhar. Pronto." });
});

test("only what was not read yet is read", () => {
  expect(unsaid("One. Two.", "One.", false)).toBe("Two.");
  expect(unsaid("One. Two.", "One. Two.", true)).toBe("");
  expect(unsaid("Changed. Two.", "One.", false)).toBe("");
  expect(unsaid("One. Two! Three.", "One. Two. Th", true)).toBe("Two! Three.");
});

const run = (inputs: VoiceInput[], from: VoiceMode = VOICE_OFF) =>
  inputs.reduce(
    (at, input) => {
      const step = voiceStep(at.mode, input);
      return { mode: step.mode, did: step.effects.map((e) => e.do) };
    },
    { mode: from, did: [] as string[] },
  );

test("with live voice the microphone opens without a spoken greeting", () => {
  expect(run([{ type: "on", quiet: true }])).toEqual({ mode: { phase: "listening", after: "listen" }, did: ["listen"] });
});

test("an answer is read as it is written and the microphone waits for the turn to end", () => {
  const waiting: VoiceMode = { phase: "waiting", after: "listen" };
  const reading = run([{ type: "saying", text: "One." }], waiting);
  expect(reading).toEqual({ mode: { phase: "speaking", after: "more" }, did: ["listen", "speak"] });
  expect(run([{ type: "saying", text: "Two." }], reading.mode).did).toEqual(["add"]);
  expect(run([{ type: "spoken" }], reading.mode)).toEqual({ mode: waiting, did: ["unlisten"] });
  const last = run([{ type: "rest", text: "" }], reading.mode);
  expect(last).toEqual({ mode: { phase: "speaking", after: "listen" }, did: [] });
  expect(run([{ type: "spoken" }], last.mode).mode.phase).toBe("listening");
  expect(run([{ type: "rest", text: "" }], waiting)).toEqual({ mode: { phase: "listening", after: "listen" }, did: ["listen"] });
});

test("talking over an answer that is still being written keeps it quiet", () => {
  const talking = run([{ type: "heard" }], { phase: "speaking", after: "more" });
  expect(talking).toEqual({ mode: { phase: "listening", after: "listen" }, did: ["hush", "arm"] });
  expect(run([{ type: "saying", text: "More." }], talking.mode).did).toEqual([]);
  expect(run([{ type: "rest", text: "More." }], talking.mode).did).toEqual([]);
});

test("the first thing read is short so the voice starts soon, and nothing is lost", () => {
  const text =
    "Encontrei três problemas no componente de voz, e todos vinham do mesmo lugar que a gente já tinha visto. O primeiro é que cada trecho carregava o modelo de novo. O segundo é que a resposta só era lida no fim. Já corrigi os dois e rodei os testes.";
  const chunks = readingChunks(text, true);
  expect(chunks[0]).toBe("Encontrei três problemas no componente de voz,");
  expect(chunks.join(" ")).toBe(text);
  expect(chunks.slice(1).every((c) => c.length <= 140)).toBe(true);
  expect(readingChunks("Sim. Pode.", true)).toEqual(["Sim.", "Pode."]);
  expect(readingChunks("", true)).toEqual([]);
});

test("a Crew voice reads unless a browser voice was picked", () => {
  expect(crewVoice({})).toBe(0);
  expect(crewVoice({ voice: "crew:7" })).toBe(7);
  expect(crewVoice({ voice: "crew:99" })).toBe(0);
  expect(crewVoice({ voice: "uri:Luciana" })).toBe(0);
  expect(crewVoice({ voice: "uri:Luciana", browser: true })).toBe(null);
  expect(CREW_VOICES).toHaveLength(10);
});
