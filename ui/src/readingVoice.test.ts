import { describe, expect, test } from "bun:test";
import { readingFor, voiceLanguage, voicesFor, type VoiceLike } from "./readingVoice";
import { LANGUAGES, qualitiesFor } from "./VoiceSettings";
import type { VoiceModel } from "./protocol";

const v = (name: string, lang: string, localService = true): VoiceLike => ({ voiceURI: `uri:${name}`, name, lang, localService });
const voices = [v("Samantha", "en-US"), v("Google português do Brasil", "pt-BR", false), v("Luciana", "pt-BR"), v("Joana", "pt_PT"), v("Monica", "es-ES")];

describe("reading voices", () => {
  test("a voice's language is its code without the region", () => {
    expect(voiceLanguage(v("x", "pt-BR"))).toBe("pt");
    expect(voiceLanguage(v("x", "pt_PT"))).toBe("pt");
    expect(voiceLanguage(v("x", "EN-gb"))).toBe("en");
  });

  test("Portuguese lists the Portuguese voices, on-device ones first", () => {
    expect(voicesFor(voices, "pt").map((x) => x.name)).toEqual(["Luciana", "Joana", "Google português do Brasil"]);
    expect(voicesFor(voices, "auto")).toHaveLength(voices.length);
    expect(voicesFor(voices, "ja")).toEqual([]);
  });

  test("the chosen voice reads in its own language, else the chosen language does", () => {
    expect(readingFor(voices, { voice: "uri:Luciana", lang: "pt" })).toEqual({ voice: voices[2], lang: "pt-BR" });
    // A voice the browser no longer has: the language still holds.
    expect(readingFor(voices, { voice: "uri:Gone", lang: "pt" })).toEqual({ lang: "pt" });
    expect(readingFor(voices, { lang: "auto" })).toEqual({});
    expect(readingFor(voices, {})).toEqual({});
  });
});

describe("voice settings", () => {
  const model = (file: string, englishOnly: boolean): VoiceModel => ({ file, name: file, sizeMb: 1, englishOnly, installed: false });
  const models = [model("ggml-small-q5_1.bin", false), model("ggml-small.en-q5_1.bin", true)];

  test("three qualities stand for the catalogue, English-only models for English alone", () => {
    const m = (file: string, sizeMb: number, installed = false): VoiceModel => ({ file, name: file, sizeMb, installed, englishOnly: file.includes(".en") });
    const models = [m("ggml-tiny-q5_1.bin", 32), m("ggml-base-q5_1.bin", 60, true), m("ggml-base.en-q5_1.bin", 60), m("ggml-small-q5_1.bin", 190), m("ggml-small.en-q5_1.bin", 190), m("ggml-small.bin", 488), m("ggml-large-v3-turbo-q5_0.bin", 574), m("ggml-large-v3-turbo-q8_0.bin", 874), m("ggml-large-v3-q5_0.bin", 1081)];
    const files = (language: string, inUse: string | null = null) => qualitiesFor(models, language, inUse).map((q) => q.model.file);
    // One already on the host is used before another is fetched.
    expect(files("en")).toEqual(["ggml-base-q5_1.bin", "ggml-small.en-q5_1.bin", "ggml-large-v3-turbo-q5_0.bin"]);
    expect(files("pt")).toEqual(["ggml-base-q5_1.bin", "ggml-small-q5_1.bin", "ggml-large-v3-turbo-q5_0.bin"]);
    // An older choice of the same kind stays what is in use.
    expect(files("pt", "ggml-small.bin")[1]).toBe("ggml-small.bin");
  });

  test("Portuguese is among the first languages, after Auto and English", () => {
    expect(LANGUAGES.slice(0, 3).map((l) => l.value)).toEqual(["auto", "en", "pt"]);
  });
});
