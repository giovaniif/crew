import { type ReactNode, useState } from "react";
import { mySteps } from "@/entities/slack";
import type { Actions, SlackAppOp } from "@/entities/yard";
import { Steps, TokenField } from "@/features/slack-setup";
import type { SlackView } from "@/shared/api";
import { Dialog, Icon, SLACK_MARK } from "@/shared/ui";
import { APPS } from "../config/apps";

export function ConnectSlack({ view, actions, onClose }: { view: SlackView; actions: Actions; onClose(): void }) {
  const me = view.me;
  const workspaces = view.workspaces ?? [];
  const [other, setOther] = useState(false);
  const [paste, setPaste] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const origin = window.location.origin;
  const run = async (op: SlackAppOp, fields: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    const r = await actions.slackApp(op, fields);
    setBusy(false);
    if (r.error) setError(r.error);
  };
  const { steps, at } = mySteps(view);
  let body: ReactNode;
  if (!me && workspaces.length > 0 && !other) {
    body = (
      <>
        <p>Crew reads your direct messages and the channels you choose, as you, through a Slack app of your own. Choose the workspace:</p>
        <div className="slack-workspaces" role="group" aria-label="Slack workspaces">
          {workspaces.map((w) => (
            <button
              type="button"
              key={w.teamId}
              className="picker-item menu-item"
              disabled={busy}
              onClick={() => void run("slack.me.create", { teamId: w.teamId, origin })}
            >
              <Icon d={SLACK_MARK} size={14} />
              <span>{w.teamName}</span>
            </button>
          ))}
        </div>
        <div className="row">
          <button type="button" className="btn-text" onClick={() => setOther(true)}>
            Another workspace
          </button>
        </div>
      </>
    );
  } else if (!me) {
    body = (
      <>
        <p>Crew reads your direct messages and the channels you choose, as you, through a Slack app of your own. Slack makes it from a configuration token:</p>
        <a className="btn" href={APPS} target="_blank" rel="noopener noreferrer">
          Get config token
        </a>
        <ol className="login-steps">
          <li>In Slack app settings, find “Your App Configuration Tokens” and choose Generate Token.</li>
          <li>Select your workspace.</li>
          <li>Copy the Refresh Token (it starts with xoxe-) and paste it below.</li>
        </ol>
        <TokenField
          label="Configuration refresh token"
          placeholder="xoxe-…"
          busy={busy}
          button="Create my Slack app"
          onSubmit={(t) => void run("slack.grant", { token: t, me: true, origin })}
        />
      </>
    );
  } else if (me.step === "install" && me.authorizeUrl && !paste) {
    body = (
      <>
        <p>Your Slack app is made. Approve it in Slack, signed in as yourself. Then one token is left, here.</p>
        <a className="btn-primary" href={me.authorizeUrl} target="_blank" rel="noopener noreferrer">
          Approve in Slack
        </a>
        <p className="form-hint">
          The link works once, for 30 minutes. If your workspace needs an admin to approve new apps, Slack sends them your request; once they approve it, choose
          New link and approve again.
        </p>
        <div className="row">
          <button type="button" className="btn-text" disabled={busy} onClick={() => void run("slack.me.authorize", { origin })}>
            New link
          </button>
          <button type="button" className="btn-text" onClick={() => setPaste(true)}>
            Paste your user token instead
          </button>
        </div>
      </>
    );
  } else if (me.step === "install") {
    body = (
      <>
        <p>Your Slack app is made. Install it in your workspace:</p>
        <ol className="login-steps">
          <li>
            Open its{" "}
            <a href={`${APPS}/${me.appId}/install-on-team`} target="_blank" rel="noopener noreferrer">
              Install App page
            </a>{" "}
            and choose Install to {me.teamName || "your workspace"}, then Allow.
          </li>
          <li>Copy the User OAuth Token (it starts with xoxp-) and paste it below.</li>
        </ol>
        <TokenField label="User token" placeholder="xoxp-…" busy={busy} button="Next" onSubmit={(t) => void run("slack.me.userToken", { token: t })} />
        {!me.canRedirect && <p className="form-hint">Slack sends you back to Crew on its own once Crew has an https address.</p>}
      </>
    );
  } else {
    body = (
      <>
        <p>
          Approved. Last, Crew keeps a connection open to Slack, which takes an app-level token. Slack only makes those by hand, on the app's Basic Information
          page:
        </p>
        <a className="btn" href={`${APPS}/${me.appId}/general`} target="_blank" rel="noopener noreferrer">
          Open Basic Information
        </a>
        <ol className="login-steps">
          <li>Under App-Level Tokens, choose Generate Token and Scopes.</li>
          <li>Name it crew, Add Scope connections:write, then Generate.</li>
          <li>Copy the token (it starts with xapp-) and paste it below.</li>
        </ol>
        <TokenField label="App-level token" placeholder="xapp-…" busy={busy} button="Connect" onSubmit={(t) => void run("slack.me.appToken", { token: t })} />
      </>
    );
  }
  return (
    <Dialog title="Connect your Slack" icon={<Icon d={SLACK_MARK} size={16} />} onClose={onClose}>
      <Steps steps={steps} at={at} />
      {body}
      {error && (
        <p className="page-error" role="alert">
          {error}
        </p>
      )}
      <p className="form-hint">Tokens stay on this host, readable by you alone.</p>
    </Dialog>
  );
}
