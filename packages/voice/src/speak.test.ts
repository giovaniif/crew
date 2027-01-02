import { expect, test } from "bun:test";
import { SPOKEN_RATE, type Voice } from "./engine";
import { fromPcm, toPcm } from "./lines";
import { type Said, Speaker } from "./speak";

const line = (id: string, text: string) => ({ id, text, language: "pt", voice: 0, speed: 1 });

function setup(voice: Voice) {
  const said: Said[] = [];
  return { said, speaker: new Speaker(voice, (s) => said.push(s)) };
}

test("lines are spoken in the order they came, in pieces of a second at most", async () => {
  const { said, speaker } = setup({ say: async (text) => new Float32Array(text === "long" ? SPOKEN_RATE * 2.5 : 100) });
  speaker.say(line("a", "long"));
  speaker.say(line("b", "short"));
  await Bun.sleep(5);
  expect(said.map((s) => `${s.id}:${s.kind}`)).toEqual(["a:audio", "a:audio", "a:audio", "a:spoken", "b:audio", "b:spoken"]);
});

test("a cancelled line is dropped, also while it is being made", async () => {
  const { said, speaker } = setup({
    say: async () => {
      await Bun.sleep(5);
      return new Float32Array(10);
    },
  });
  for (const id of ["a", "b", "c"]) speaker.say(line(id, id));
  speaker.cancel("a");
  speaker.cancel("b");
  await Bun.sleep(40);
  expect(said.map((s) => `${s.id}:${s.kind}`)).toEqual(["c:audio", "c:spoken"]);
});

test("a line that fails says so and the next one is spoken", async () => {
  const { said, speaker } = setup({
    say: async (text) => {
      if (text === "bad") throw new Error("no such language");
      return new Float32Array(10);
    },
  });
  speaker.say(line("a", "bad"));
  speaker.say(line("b", "good"));
  await Bun.sleep(5);
  expect(said[0]).toEqual({ id: "a", kind: "error", message: "no such language" });
  expect(said.at(-1)).toEqual({ id: "b", kind: "spoken" });
});

test("audio survives the trip as 16-bit samples", () => {
  const back = fromPcm(toPcm(new Float32Array([0, 0.5, -0.5, 1, -1, 2])));
  expect(Array.from(back, (s) => Math.round(s * 100) / 100)).toEqual([0, 0.5, -0.5, 1, -1, 1]);
});
