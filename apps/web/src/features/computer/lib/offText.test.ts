import { expect, test } from "bun:test";
import { offText } from "./offText";

test("losing the computer while in control says the agents have it back", () => {
  expect(offText("", true)).toContain("Your agents can see and use the computer again");
  expect(offText("Crew restarted", true)).toContain("Crew restarted");
  expect(offText("Crew restarted", false)).toBe("Crew restarted");
  expect(offText("", false)).toBe("The computer disconnected.");
});
