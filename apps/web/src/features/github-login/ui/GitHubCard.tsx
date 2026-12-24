import { useState } from "react";
import { ServiceTile } from "@/entities/connector";
import { type Actions, hostName, type State } from "@/entities/yard";
import { CLOSE, ConfirmButton, HeaderMenu, HeaderMenuItem, REFRESH } from "@/shared/ui";
import { GITHUB, GITHUB_ABOUT } from "../config/service";
import { GitHubDialog } from "./GitHubDialog";

export function GitHubCard({ state, actions, host }: { state: State; actions: Actions; host: string }) {
  const [open, setOpen] = useState(false);
  const github = state.engines[host]?.github;
  const dialog = open && <GitHubDialog state={state} actions={actions} host={host} onClose={() => setOpen(false)} />;
  if (!github?.loggedIn) {
    return (
      <>
        <div className="cx-avail" role="group" aria-label="GitHub">
          <ServiceTile service={GITHUB} size="md" />
          <span className="cx-avail-text">
            <strong>GitHub</strong>
            <span className="muted small">{github?.error ?? GITHUB_ABOUT}</span>
          </span>
          <button type="button" className="btn btn-small" aria-haspopup="dialog" aria-label="Connect GitHub" onClick={() => setOpen(true)}>
            Connect
          </button>
        </div>
        {dialog}
      </>
    );
  }
  return (
    <>
      <article className="cx-card cx-card-small" aria-label="GitHub">
        <ServiceTile service={GITHUB} size="md" />
        <span className="cx-avail-text">
          <strong>GitHub</strong>
          <span className="muted small">{github.account ?? hostName(state, host)}</span>
        </span>
        <span className="cx-state cx-state-ok">
          <span className="sr-only">Connected</span>
        </span>
        <HeaderMenu label="GitHub actions">
          {(close) => (
            <>
              <HeaderMenuItem
                icon={REFRESH}
                onClick={() => {
                  close();
                  setOpen(true);
                }}
              >
                Change account
              </HeaderMenuItem>
              <ConfirmButton
                icon={CLOSE}
                text="Disconnect"
                label="Disconnect GitHub"
                title="Signs this host out of GitHub. To revoke Crew's access everywhere, remove GitHub CLI in GitHub's settings."
                onConfirm={() => {
                  close();
                  actions.signOut(host, "github");
                }}
              />
            </>
          )}
        </HeaderMenu>
      </article>
      {dialog}
    </>
  );
}
