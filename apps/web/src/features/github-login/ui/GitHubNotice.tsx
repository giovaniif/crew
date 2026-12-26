import { useState } from "react";
import { type Actions, hostName, hostOnline, type State } from "@/entities/yard";
import { GitHubDialog } from "./GitHubDialog";

const DISMISSED = "crew.github-notice-dismissed";

export function GitHubNotice({ state, actions, host }: { state: State; actions: Actions; host: string }) {
  const [open, setOpen] = useState(false);
  const [, setDismissals] = useState(0);
  const key = `${DISMISSED}.${host}`;
  const dismissed = localStorage.getItem(key) === "1";
  const github = state.engines[host]?.github;
  const needed = !dismissed && hostOnline(state, host) && github?.installed && github.loggedIn === false;
  if (!needed && !open) return null;
  const dismiss = () => {
    localStorage.setItem(key, "1");
    setDismissals((n) => n + 1);
  };
  return (
    <>
      {needed && (
        <div className="engine-notice">
          <span className="engine-notice-text">Connect GitHub on {hostName(state, host)} to clone, push and open pull requests.</span>
          <span className="spacer" />
          <button type="button" className="btn-text" onClick={dismiss}>
            Not now
          </button>
          <button type="button" className="btn-primary" onClick={() => setOpen(true)}>
            Connect GitHub
          </button>
        </div>
      )}
      {open && <GitHubDialog state={state} actions={actions} host={host} onClose={() => setOpen(false)} />}
    </>
  );
}
