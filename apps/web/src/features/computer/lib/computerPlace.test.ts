import { expect, test } from "bun:test";
import { initial, type State } from "@/entities/yard";
import type { HostEntry } from "@/shared/api";
import { computerPlace } from "./computerPlace";

const MAC = { computer: { missing: ["Xvnc"], system: "macos" } };
const BARE = { computer: { missing: ["Xvnc"], system: "linux" } };
const READY = { computer: { missing: [], system: "linux" } };

const host = (id: string, status: HostEntry["status"] = "connected"): HostEntry => ({ id, name: id, kind: "ssh", status });
const having = (engines: State["engines"], hosts: HostEntry[] = []): State => ({ ...initial, connected: true, engines, hosts });

test("a Mac shows the computer of a connected host that has one", () => {
  expect(computerPlace(having({ local: MAC, h1: BARE, h2: READY }, [host("h1"), host("h2")]), null)).toEqual({ kind: "ready", host: "h2", hosts: ["h2"] });
});

test("this machine's own computer comes first, until another is chosen", () => {
  const state = having({ local: READY, h1: READY }, [host("h1")]);
  expect(computerPlace(state, null)).toEqual({ kind: "ready", host: "local", hosts: ["local", "h1"] });
  expect(computerPlace(state, "h1")).toEqual({ kind: "ready", host: "h1", hosts: ["local", "h1"] });
});

test("the computer on screen stays while its host reconnects", () => {
  const state = having({ local: MAC, h1: READY }, [host("h1", "connecting")]);
  expect(computerPlace(state, "h1").kind).toBe("ready");
  expect(computerPlace(state, null)).toEqual({ kind: "needs-linux", offline: ["h1"] });
});

test("only Linux machines can be set up, an older Crew's host included", () => {
  const old = { computer: { missing: ["Xvnc"] } };
  expect(computerPlace(having({ local: MAC, h1: BARE }, [host("h1")]), null)).toEqual({ kind: "setup", hosts: ["h1"] });
  expect(computerPlace(having({ local: MAC, h1: old }, [host("h1")]), null)).toEqual({ kind: "setup", hosts: ["h1"] });
  expect(computerPlace(having({ local: MAC, h1: MAC, h2: BARE }, [host("h1"), host("h2")]), null)).toEqual({ kind: "setup", hosts: ["h2"] });
  expect(computerPlace(having({ local: MAC }), null)).toEqual({ kind: "needs-linux", offline: [] });
});

test("nothing is claimed before every connected host has answered", () => {
  expect(computerPlace(having({ local: MAC }, [host("h1")]), null)).toEqual({ kind: "looking" });
  expect(computerPlace({ ...initial, connected: false }, null)).toEqual({ kind: "looking" });
});
