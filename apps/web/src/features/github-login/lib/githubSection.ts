import { matchesWords } from "@/entities/connector";
import { hostOnline, type State } from "@/entities/yard";
import { GITHUB_ABOUT } from "../config/service";

export function githubSection(state: State, host: string, query: string): "connected" | "available" | null {
  const github = state.engines[host]?.github;
  if (!github?.installed || !hostOnline(state, host)) return null;
  if (!matchesWords(`GitHub ${GITHUB_ABOUT} ${github.account ?? ""}`, query)) return null;
  return github.loggedIn ? "connected" : "available";
}
