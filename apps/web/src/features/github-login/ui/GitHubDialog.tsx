import { type ReactNode, useEffect, useRef } from "react";
import { type Actions, hostName, loginKey, type State } from "@/entities/yard";
import { CHECK, CopyButton, Dialog, Icon } from "@/shared/ui";

const CLOSES_AFTER_MS = 1500;

export function GitHubDialog({ state, actions, host, onClose }: { state: State; actions: Actions; host: string; onClose(): void }) {
  const machine = hostName(state, host);
  const current = state.logins[loginKey(host, "github")];
  const earlier = useRef(current);
  const login = current === earlier.current ? undefined : current;
  const start = () => {
    earlier.current = current;
    actions.login(host, "github");
  };
  useEffect(start, []);
  const done = login?.state === "done";
  const ended = done || login?.state === "failed" || login?.state === "cancelled";
  const warning = done ? login.warning : undefined;
  useEffect(() => {
    if (!done || warning) return;
    const timer = setTimeout(onClose, CLOSES_AFTER_MS);
    return () => clearTimeout(timer);
  }, [done, warning]);
  const close = () => {
    if (!ended) actions.loginCancel(host, "github");
    onClose();
  };
  let body: ReactNode;
  if (login?.state === "code") {
    body = (
      <>
        <ol className="login-steps">
          <li>Copy this code:</li>
        </ol>
        <div className="copy-line">
          <code>{login.code}</code>
          <CopyButton text={login.code ?? ""} />
        </div>
        <ol className="login-steps" start={2}>
          <li>
            <a className="btn-primary" href={login.url} target="_blank" rel="noreferrer">
              Open GitHub
            </a>
          </li>
          <li>Enter the code and approve.</li>
        </ol>
        <p className="form-hint">This closes by itself once you've approved. The code expires after 15 minutes.</p>
      </>
    );
  } else if (done) {
    body = (
      <>
        <p className="login-done">
          <Icon d={CHECK} /> GitHub is connected on {machine}.
        </p>
        {warning && (
          <p className="bad" role="alert">
            {warning}
          </p>
        )}
      </>
    );
  } else if (ended) {
    body = (
      <>
        <p className="bad" role="alert">
          {login?.error || "The login did not finish."}
        </p>
        <button type="button" className="btn-primary" onClick={start}>
          Try again
        </button>
      </>
    );
  } else body = <p className="muted">Asking GitHub for a code…</p>;
  return (
    <Dialog title="Connect GitHub" detail={`On ${machine}`} onClose={close}>
      {body}
    </Dialog>
  );
}
