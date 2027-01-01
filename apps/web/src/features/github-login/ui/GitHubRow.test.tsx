import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { type Actions, initial, type State } from "@/entities/yard";
import { githubSection } from "../lib/githubSection";
import { GitHubRow } from "./GitHubRow";

const github = (loggedIn: boolean, installed = true): State => ({
  ...initial,
  connected: true,
  engines: { local: { github: { installed, loggedIn, account: loggedIn ? "octo" : null } } },
});

test("GitHub is listed as a connector, where its login says", () => {
  expect(githubSection(github(true), "local", "")).toBe("connected");
  expect(githubSection(github(false), "local", "pull req")).toBe("available");
  expect(githubSection(github(true), "local", "linear")).toBeNull();
  expect(githubSection(github(false, false), "local", "")).toBeNull();
});

test("its words are found in any order, like every other service's", () => {
  expect(githubSection(github(false), "local", "requests github")).toBe("available");
  expect(githubSection(github(false), "local", "requests gitlab")).toBeNull();
});

test("the row says the account, or offers to connect", () => {
  const row = (state: State) => renderToStaticMarkup(<GitHubRow state={state} actions={{} as Actions} host="local" onOpen={() => {}} />);
  expect(row(github(true))).toContain("octo");
  expect(row(github(false))).toContain("Connect GitHub");
});
