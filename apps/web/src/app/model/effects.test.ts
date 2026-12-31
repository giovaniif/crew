import { expect, test } from "bun:test";
import { join } from "node:path";
import { Glob } from "bun";

const SOURCES = join(import.meta.dir, "../..");
const EFFECT_RETURNS_SCROLL = /use(?:Layout)?Effect\(\s*\(\) =>(?!\s*(?:\{|void ))[^;]*?scrollIntoView/g;
const BLOCK_RETURNS_SCROLL = /\breturn\b(?!\s*(?:\(\) =>|void ))[^;{}]*?scrollIntoView/g;

const returnsScroll = (text: string) => [EFFECT_RETURNS_SCROLL, BLOCK_RETURNS_SCROLL].flatMap((pattern) => [...text.matchAll(pattern)].map((m) => m[0]));

test("no effect returns the promise scrollIntoView gives, which React would call as a cleanup", async () => {
  const bad: string[] = [];
  let read = 0;
  for await (const file of new Glob("**/*.tsx").scan(SOURCES)) {
    read += 1;
    const text = await Bun.file(join(SOURCES, file)).text();
    for (const match of returnsScroll(text)) bad.push(`${file}: ${match}`);
  }
  expect(read).toBeGreaterThan(100);
  expect(bad).toEqual([]);
});

test("the check sees one-line, multiline and block effects, and leaves the safe ones alone", () => {
  for (const bad of [
    "useEffect(() => row.current?.scrollIntoView(), []);",
    "useEffect(\n  () =>\n    row.current\n      ?.scrollIntoView({ block: 'nearest' }),\n  [],\n);",
    "useLayoutEffect(() => { return node.scrollIntoView(); }, []);",
    "useEffect(() => {\n  return node\n    .scrollIntoView();\n}, []);",
  ])
    expect(returnsScroll(bad)).not.toEqual([]);
  for (const fine of [
    "useEffect(() => void row.current?.scrollIntoView(), []);",
    "useEffect(() => { row.current?.scrollIntoView(); }, []);",
    "useEffect(() => { if (!row) return; row.scrollIntoView(); }, []);",
  ])
    expect(returnsScroll(fine)).toEqual([]);
});
