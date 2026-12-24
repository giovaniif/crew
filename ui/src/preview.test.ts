import { describe, expect, test } from "bun:test";
import { portsOf, previewHref, previewsHere, tunnelsOf, type Tunnel } from "./preview";
import { initial, parseHash, reduce, routeHash } from "./store";

const t = (port: number, x: Partial<Tunnel>): Tunnel => ({ port, sessions: [], running: false, open: false, closed: false, ...x });
const url = "https://crew-{port}.example.com";

describe("dev servers", () => {
  test("a localhost address becomes one this browser can open", () => {
    expect(previewHref(url, "http://localhost:5173")).toBe("https://crew-5173.example.com/");
    expect(previewHref(url, "http://127.0.0.1:3000/a?b=1#c")).toBe("https://crew-3000.example.com/a?b=1#c");
    expect(previewHref(url, "http://0.0.0.0:8080?x")).toBe("https://crew-8080.example.com/?x");
    expect(previewHref(url, "http://[::1]:4321/")).toBe("https://crew-4321.example.com/");
  });

  test("anything else stays as it is", () => {
    for (const href of ["https://example.com:5173", "http://localhost", "http://localhost:80", "http://localhost:99999", "http://localhost:5173.evil.com", "http://localhost.evil.com:5173"]) {
      expect(previewHref(url, href)).toBeNull();
    }
    expect(previewHref(null, "http://localhost:5173")).toBeNull();
    expect(previewsHere({ url, ports: [] }, "localhost")).toBeNull();
  });

  test("a session lists its own", () => {
    const state = reduce(initial, { t: "server", msg: { op: "previews", previews: { url, ports: [t(5173, { sessions: ["s1"], running: true }), t(3000, { sessions: ["s2"], running: true }), t(4000, { open: true }), t(4001, { closed: true })] } } });
    expect(portsOf(state.previews, "s1")).toEqual([5173]);
    expect(portsOf(null, "s1")).toEqual([]);
    // Closed with nothing running is over; open without a known session still counts.
    expect(tunnelsOf(state.previews).map((p) => p.port)).toEqual([5173, 3000, 4000]);
  });

  test("the way in keeps the page asked for", () => {
    const route = { page: "preview", port: 5173, path: "/a/b?c=1" } as const;
    expect(routeHash(route)).toBe("#/preview/5173/a/b?c=1");
    expect(parseHash("#/preview/5173/a/b?c=1")).toEqual(route);
    expect(parseHash("#/preview/5173")).toEqual({ page: "preview", port: 5173, path: "/" });
  });
});
