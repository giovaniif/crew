import { expect, test } from "bun:test";
import { type Gate, type Hearing, RATE } from "./engine";
import { type Heard, Listener, quietest, unfinished } from "./listener";

const FRAME = 512;
const loud: Gate = { voiced: (frame) => frame.some((s) => Math.abs(s) > 0.1), reset() {} };

const sound = (seconds: number, level = 0.5) => new Float32Array(Math.round((seconds * RATE) / FRAME) * FRAME).fill(level);
const silence = (seconds: number) => sound(seconds, 0);

function setup(words: (samples: Float32Array) => string) {
  const heard: Heard[] = [];
  const lengths: number[] = [];
  const hearing: Hearing = {
    decode: async (samples) => {
      lengths.push(samples.length / RATE);
      return words(samples);
    },
  };
  const listener = new Listener(
    hearing,
    loud,
    (h) => heard.push(h),
    () => 0,
  );
  const feed = async (samples: Float32Array) => {
    for (let at = 0; at < samples.length; at += 1600) {
      listener.push(samples.slice(at, at + 1600));
      await Bun.sleep(0);
    }
  };
  return { listener, heard, lengths, feed };
}

const spokenSeconds = (samples: Float32Array) => samples.filter((s) => s > 0.1).length / RATE;
const counted = (samples: Float32Array) =>
  Array.from({ length: Math.max(1, Math.round(spokenSeconds(samples) * 2)) }, (_, i) => `w${i + 1}`)
    .join(" ")
    .concat(".");

test("words show while the person is still talking, and settle once after a pause", async () => {
  const { heard, feed } = setup(counted);
  await feed(sound(2));
  const partials = heard.filter((h) => h.kind === "partial");
  expect(partials.length).toBeGreaterThan(2);
  expect(partials.every((p) => !p.text.endsWith("."))).toBe(true);
  expect(heard.some((h) => h.kind === "final")).toBe(false);
  await feed(silence(1));
  expect(heard.filter((h) => h.kind === "final")).toEqual([{ kind: "final", segment: 0, text: "w1 w2 w3 w4." }]);
});

test("the text is decoded during the pause, so settling it costs no more decoding", async () => {
  const { lengths, feed } = setup(counted);
  await feed(sound(1));
  await feed(silence(0.5));
  const before = lengths.length;
  await feed(silence(1));
  expect(lengths.length).toBe(before);
});

test("silence is never decoded", async () => {
  const { heard, lengths, feed } = setup(counted);
  await feed(silence(5));
  expect(lengths).toEqual([]);
  expect(heard).toEqual([]);
});

test("a short pause keeps the sentence going and an unfinished one waits longer", async () => {
  const { heard, feed } = setup((s) => (spokenSeconds(s) > 1.5 ? "faz um commit na main." : "faz um commit na."));
  await feed(sound(1));
  await feed(silence(1.2));
  expect(heard.some((h) => h.kind === "final")).toBe(false);
  expect(heard.filter((h) => h.kind === "speech").map((h) => h.on)).toEqual([true, false]);
  await feed(sound(1));
  await feed(silence(1));
  expect(heard.filter((h) => h.kind === "final")).toEqual([{ kind: "final", segment: 0, text: "faz um commit na main." }]);
});

test("stopping settles what was said at once and ends", async () => {
  const { listener, heard, feed } = setup(counted);
  await feed(sound(1));
  listener.stop();
  await Bun.sleep(5);
  expect(heard.slice(-2)).toEqual([{ kind: "final", segment: 0, text: "w1 w2." }, { kind: "done" }]);
});

test("stopping in silence just ends", async () => {
  const { listener, heard, feed } = setup(counted);
  await feed(sound(1));
  await feed(silence(3));
  listener.stop();
  await Bun.sleep(5);
  expect(heard.at(-1)).toEqual({ kind: "done" });
});

test("a stop that arrives together with the last audio is not lost", async () => {
  const { listener, heard, feed } = setup(counted);
  await feed(silence(1));
  listener.push(silence(0.1));
  listener.stop();
  await Bun.sleep(5);
  expect(heard).toEqual([{ kind: "done" }]);
});

test("a cancelled listener says nothing more", async () => {
  const { listener, heard, feed } = setup(counted);
  await feed(sound(1));
  listener.cancel();
  const told = heard.length;
  await feed(sound(1));
  listener.stop();
  await Bun.sleep(5);
  expect(heard.length).toBe(told);
});

test("long speech is cut where it is quietest and the rest stays on screen", async () => {
  const { heard, lengths, feed } = setup(counted);
  await feed(sound(8));
  await feed(sound(0.25, 0.101));
  await feed(sound(6));
  const final = heard.findIndex((h) => h.kind === "final");
  expect(final).toBeGreaterThan(0);
  expect(heard[final + 1]).toMatchObject({ kind: "partial", segment: 1 });
  expect(Math.max(...lengths)).toBeLessThan(12.6);
});

test("the quietest place is found", () => {
  const samples = sound(4);
  samples.fill(0, 2 * RATE, 2.3 * RATE);
  const at = quietest(samples, RATE, 3.5 * RATE) / RATE;
  expect(at).toBeGreaterThan(2);
  expect(at).toBeLessThan(2.3);
});

test("a sentence that ends in a connecting word is unfinished", () => {
  for (const text of ["Faz um commit na.", "abre o arquivo e", "I want to", "primeiro,"]) expect(unfinished(text)).toBe(true);
  for (const text of ["Sim.", "Roda os testes.", "ship it", "", "não"]) expect(unfinished(text)).toBe(false);
});

test("a word in the last, unfinished frame is still heard", async () => {
  const { listener, heard } = setup(counted);
  listener.push(new Float32Array(300).fill(0.5));
  listener.stop();
  await Bun.sleep(5);
  expect(heard.map((h) => h.kind)).toEqual(["speech", "partial", "speech", "final", "done"]);
});

test("a decoder that fails ends the line with its reason", async () => {
  const { listener, heard } = setup(() => {
    throw new Error("out of memory");
  });
  listener.push(sound(1));
  listener.stop();
  await Bun.sleep(5);
  expect(heard.at(-1)).toEqual({ kind: "error", message: "out of memory" });
  listener.push(sound(1));
  expect(heard.filter((h) => h.kind === "error")).toHaveLength(1);
});
