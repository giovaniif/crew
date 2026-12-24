import { join, relative } from "node:path";
import { findComments, lineOf, stripComments, tokensOf } from "./comments";
import { firstLineOf, languageOf, ROOT, trackedFiles } from "./files";
import { checkLayers } from "./layers";

export interface Problem {
  file: string;
  line: number;
  rule: string;
  message: string;
}

async function comments(paths: string[], fix: boolean): Promise<Problem[]> {
  const problems: Problem[] = [];
  let changed = 0;
  for (const file of paths) {
    const path = join(ROOT, file);
    const language = languageOf(file, firstLineOf(path));
    if (!language) continue;
    const source = await Bun.file(path).text();
    const spans = findComments(language, source);
    if (spans.length === 0) continue;
    if (!fix) {
      for (const span of spans)
        problems.push({ file, line: lineOf(source, span.start), rule: "no-comments", message: source.slice(span.start, span.end).split("\n")[0].slice(0, 80) });
      continue;
    }
    const stripped = stripComments(language, source);
    if (tokensOf(language, stripped).join("\0") !== tokensOf(language, source).join("\0") || findComments(language, stripped).length > 0) {
      problems.push({ file, line: 1, rule: "no-comments", message: "removing the comments would change the code; edit this file by hand" });
      continue;
    }
    await Bun.write(path, stripped);
    changed += 1;
  }
  if (fix) console.log(`comments: rewrote ${changed} files`);
  return problems;
}

async function ui(): Promise<Problem[]> {
  const sources = new Map<string, string>();
  for (const file of trackedFiles()) if (file.startsWith("ui/src/")) sources.set(file.slice("ui/src/".length), await Bun.file(join(ROOT, file)).text());
  return checkLayers(sources).map((problem) => ({ ...problem, file: `ui/src/${problem.file}` }));
}

const [command = "all", ...rest] = process.argv.slice(2);
const fix = rest.includes("--fix");
const named = rest.filter((arg) => !arg.startsWith("--")).map((arg) => relative(ROOT, join(process.cwd(), arg)));
const files = named.length > 0 ? named : trackedFiles();

const problems: Problem[] = [];
if (command === "comments" || command === "all") problems.push(...(await comments(files, fix)));
if (command === "ui" || command === "all") problems.push(...(await ui()));

for (const problem of problems) console.error(`${problem.file}:${problem.line} [${problem.rule}] ${problem.message}`);
if (problems.length > 0) {
  console.error(`\n${problems.length} problem(s)`);
  process.exit(1);
}
