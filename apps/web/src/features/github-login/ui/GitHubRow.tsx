import { ServiceTile } from "@/entities/connector";
import { type Actions, hostName, type State } from "@/entities/yard";
import { HeaderMenu, MenuAction, Row } from "@/shared/ui";
import { GITHUB, GITHUB_ABOUT } from "../config/service";

export function GitHubRow({ state, actions, host, onOpen }: { state: State; actions: Actions; host: string; onOpen(): void }) {
  const github = state.engines[host]?.github;
  const connected = !!github?.loggedIn;
  return (
    <Row
      label={GITHUB.name}
      className="service-line"
      icon={<ServiceTile service={GITHUB} size="sm" />}
      title={GITHUB.name}
      detail={connected ? (github.account ?? hostName(state, host)) : github?.error ? <span className="bad">{github.error}</span> : GITHUB_ABOUT}
    >
      {connected ? (
        <HeaderMenu label="GitHub actions">
          {(close) => (
            <>
              <MenuAction
                onPick={() => {
                  close();
                  onOpen();
                }}
              >
                Change account
              </MenuAction>
              <MenuAction
                confirm="Click again to disconnect"
                title="Signs this host out of GitHub. To revoke Crew's access everywhere, remove GitHub CLI in GitHub's settings."
                onPick={() => {
                  close();
                  actions.signOut(host, "github");
                }}
              >
                Disconnect
              </MenuAction>
            </>
          )}
        </HeaderMenu>
      ) : (
        <button type="button" className="btn" aria-haspopup="dialog" aria-label="Connect GitHub" onClick={onOpen}>
          Connect
        </button>
      )}
    </Row>
  );
}
