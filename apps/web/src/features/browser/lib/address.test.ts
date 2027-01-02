import { expect, test } from "bun:test";
import { localAddress, parseTarget, tunnelOrigin } from "./address";

const template = "https://crew-{port}.example.com";

test("a port, a local address or a tunnel address names the same page", () => {
  for (const typed of ["5173/a?b=1", "localhost:5173/a?b=1", "http://127.0.0.1:5173/a?b=1", "https://crew-5173.example.com/a?b=1"]) {
    expect(parseTarget(typed, template)).toEqual({ port: 5173, path: "/a?b=1" });
  }
  expect(parseTarget("5173", template)).toEqual({ port: 5173, path: "/" });
});

test("other sites are not opened", () => {
  expect(parseTarget("google.com", template)).toBeNull();
  expect(parseTarget("https://crew-5173.example.org/", template)).toBeNull();
});

test("the tunnel address is shown as the local one", () => {
  expect(tunnelOrigin(template, 5173)).toBe("https://crew-5173.example.com");
  expect(localAddress("https://crew-5173.example.com/a?b=1#c", 5173)).toBe("localhost:5173/a?b=1#c");
});
