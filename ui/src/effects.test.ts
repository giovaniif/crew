import { expect, test } from "bun:test";
import { Glob } from "bun";

// scrollIntoView returns a promise in current browsers. An effect that returns
// it hands React a cleanup that is not a function, and the whole page goes
// blank when the component leaves.
test("no effect returns what scrollIntoView returns", async () => {
  const bad: string[] = [];
  for await (const file of new Glob("**/*.tsx").scan(import.meta.dir)) {
    const text = await Bun.file(`${import.meta.dir}/${file}`).text();
    for (const m of text.matchAll(/use(?:Layout)?Effect\(\(\) => (?!\{|void )[^\n]*scrollIntoView/g)) bad.push(`${file}: ${m[0]}`);
  }
  expect(bad).toEqual([]);
});
