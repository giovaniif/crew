import { describe, expect, test } from "bun:test";
import { folderNameProblem, folderToCreate, namesNothing } from "./newFolder";

const code = { op: "fs.dirs" as const, path: "/w/code", dirs: [{ name: "site", git: true }] };
const typing = (query: string) => ({ query, expanded: query, browsing: query.startsWith("/"), workspace: "/w/code" });

describe("a new folder", () => {
  test("is offered for a name or a path that names none", () => {
    expect(folderToCreate(typing("game"), code)).toBe("/w/code/game");
    expect(folderToCreate(typing("/w/code/game"), code)).toBe("/w/code/game");
    expect(folderToCreate(typing("/w/code/sit"), code)).toBe("/w/code/sit");
    expect(folderToCreate(typing("/w/new/game/"), { op: "fs.dirs", path: "/w/new/game", missing: "/w/new" })).toBe("/w/new/game");
  });

  test("is not offered for one that exists, is unknown yet, or could not be made", () => {
    for (const query of ["", "  ", "site", "a/b", "..", "/w/code/site", "/w/code/", "/w/code/.."]) expect(folderToCreate(typing(query), code)).toBeNull();
    expect(folderToCreate(typing("game"), undefined)).toBeNull();
    expect(folderToCreate(typing("/w/f/x"), { op: "fs.dirs", path: "/w/f", file: "/w/f" })).toBeNull();
    expect(folderToCreate(typing("/root/x"), { op: "fs.dirs", path: "/root", error: "cannot read /root" })).toBeNull();
  });

  test("is only offered once the host says nothing has that path", () => {
    expect(namesNothing("/w/notes", undefined)).toBe(false);
    expect(namesNothing("/w/notes", { op: "fs.dirs", path: "/w/notes", file: "/w/notes" })).toBe(false);
    expect(namesNothing("/w/notes", { op: "fs.dirs", path: "/w/notes", dirs: [] })).toBe(false);
    expect(namesNothing("/w/notes", { op: "fs.dirs", path: "/w/notes", missing: "/w/notes" })).toBe(true);
  });

  test("has a name of its own, not a path", () => {
    expect(folderNameProblem("my game")).toBeNull();
    expect(folderNameProblem("a/b")).not.toBeNull();
    expect(folderNameProblem("..")).not.toBeNull();
  });
});
