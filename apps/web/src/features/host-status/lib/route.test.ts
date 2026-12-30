import { expect, test } from "bun:test";
import { routeLabel } from "./route";

test("a connected host names its route and how far it is", () => {
  expect(routeLabel({ route: "direct", roundTrip: 38 })).toBe("Direct · 38 ms");
  expect(routeLabel({ route: "ssh", roundTrip: 0 })).toBe("Over SSH · 1 ms");
  expect(routeLabel({ route: "direct" })).toBe("Direct");
});

test("an offline host, or one behind an older hub, names none", () => {
  expect(routeLabel({ roundTrip: 38 })).toBeNull();
});
