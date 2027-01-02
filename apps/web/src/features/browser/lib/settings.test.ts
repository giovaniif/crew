import { expect, test } from "bun:test";
import { addProfile, readSettings, removeProfile } from "./settings";

test("the default profile is always there and broken storage is ignored", () => {
  expect(readSettings("nonsense").profile).toBe("default");
  expect(readSettings('{"profiles":[],"profile":"gone"}').profiles.map((p) => p.id)).toEqual(["default"]);
});

test("a new profile is picked, and removing it goes back to the default", () => {
  const added = addProfile(readSettings(null), "Work", "work");
  expect(added.profile).toBe("work");
  expect(removeProfile(added, "work").profile).toBe("default");
  expect(removeProfile(added, "default")).toBe(added);
});
