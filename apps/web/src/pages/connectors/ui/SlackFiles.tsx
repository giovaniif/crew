import { useState } from "react";
import type { Actions, SlackAppOp } from "@/entities/yard";
import { TokenField } from "@/features/slack-setup";
import type { SlackMe } from "@/shared/api";
import { Row } from "@/shared/ui";
import { APPS } from "../config/apps";

export function SlackFiles({ me, actions, on }: { me: SlackMe; actions: Actions; on: string | null }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (op: SlackAppOp, fields: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    const r = await actions.slackApp(op, fields);
    setBusy(false);
    if (r.error) setError(r.error);
  };
  const origin = window.location.origin;
  const asking = !me.files && !on && !!me.filesAsked;
  return (
    <Row
      title="Files, images and videos"
      detail={me.files ? "Shown here, shared as you" : on ? `Not allowed yet. Allow them on ${on}` : "Need your approval in Slack"}
      below={
        (asking || error) && (
          <>
            {asking &&
              (me.authorizeUrl ? (
                <>
                  <p>Your Slack app now asks for files. Approve it again in Slack, signed in as yourself.</p>
                  <div className="row">
                    <a className="btn-primary" href={me.authorizeUrl} target="_blank" rel="noopener noreferrer">
                      Approve in Slack
                    </a>
                    <button type="button" className="btn-text" disabled={busy} onClick={() => void run("slack.me.files", { origin })}>
                      New link
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p>
                    Your Slack app now asks for files. Open its{" "}
                    <a href={`${APPS}/${me.appId}/install-on-team`} target="_blank" rel="noopener noreferrer">
                      Install App page
                    </a>
                    , choose Reinstall, then paste the User OAuth Token here.
                  </p>
                  <TokenField
                    label="User token"
                    placeholder="xoxp-…"
                    busy={busy}
                    button="Allow files"
                    onSubmit={(t) => void run("slack.me.userToken", { token: t })}
                  />
                </>
              ))}
            {error && (
              <p className="page-error" role="alert">
                {error}
              </p>
            )}
          </>
        )
      }
    >
      {!me.files && !on && !me.filesAsked && (
        <button type="button" className="btn" disabled={busy} onClick={() => void run("slack.me.files", { origin })}>
          Allow files
        </button>
      )}
    </Row>
  );
}
