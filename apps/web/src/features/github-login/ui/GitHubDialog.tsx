import { useEffect, useRef, useState } from "react";
import { type Actions, hostName, loginKey, type State } from "@/entities/yard";
import { useEscape } from "@/shared/lib";
import { CLOSE, Icon } from "@/shared/ui";

const CLOSES_AFTER_MS = 1500;

export function GitHubDialog({ state, actions, host, onClose }: { state: State; actions: Actions; host: string; onClose(): void }) {
  const machine = hostName(state, host);
  const current = state.logins[loginKey(host, "github")];
  const earlier = useRef(current);
  const login = current === earlier.current ? undefined : current;
  const [copied, setCopied] = useState<string | null>(null);
  const code = login?.code ?? "";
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
  useEscape(true, close);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(code);
    } catch {}
  };
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Connect GitHub">
        <header className="modal-head">
          <h2>Connect GitHub on {machine}</h2>
          <span className="spacer" />
          <button type="button" className="btn-icon" aria-label="Close" onClick={close}>
            <Icon d={CLOSE} size={14} />
          </button>
        </header>
        {login?.state === "code" ? (
          <>
            <ol className="login-steps">
              <li>Copy this code:</li>
            </ol>
            <div className="login-code">
              <code>{code}</code>
              <button type="button" className="btn" onClick={copy}>
                {copied === code ? "Copied" : "Copy"}
              </button>
            </div>
            <ol className="login-steps" start={2}>
              <li>
                <a className="btn-primary login-open" href={login.url} target="_blank" rel="noreferrer">
                  Open GitHub
                </a>
              </li>
              <li>Enter the code and approve.</li>
            </ol>
            <p className="muted small">This closes by itself once you've approved. The code expires after 15 minutes.</p>
          </>
        ) : done ? (
          <>
            <p className="login-done">GitHub is connected on {machine}.</p>
            {warning && (
              <p className="bad" role="alert">
                {warning}
              </p>
            )}
          </>
        ) : ended ? (
          <>
            <p className="bad">{login?.error || "The login did not finish."}</p>
            <div className="row">
              <button type="button" className="btn-primary" onClick={start}>
                Try again
              </button>
            </div>
          </>
        ) : (
          <p className="muted">Asking GitHub for a code…</p>
        )}
      </div>
    </div>
  );
}
