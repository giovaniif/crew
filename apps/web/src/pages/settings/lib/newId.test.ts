import { expect, test } from "bun:test";
import { newId } from "./newId";

test("only an id that was not there when the add was sent counts as the added one", () => {
  expect(newId(null, ["a"])).toBeUndefined();
  expect(newId(["a"], ["a"])).toBeUndefined();
  expect(newId(["a"], ["a", "b"])).toBe("b");
});
