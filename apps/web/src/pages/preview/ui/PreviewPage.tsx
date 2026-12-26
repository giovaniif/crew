import { useEffect, useState } from "react";
import type { Actions, State } from "@/entities/yard";
import { opensItself } from "@/shared/lib";
import { MenuButton } from "@/shared/ui";

const SENT_BACK_WITHIN_MS = 5000;

export function PreviewPage({ state, actions, port, path }: { state: State; actions: Actions; port: number; path: string }) {
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const framed = window.top !== window;
  const closed = !!state.previews?.ports.some((p) => p.port === port && p.closed) && !tries;
  const asks = !tries && !opensItself(state.previews, port);
  useEffect(() => {
    if (!state.connected || asks || framed) return;
    const mark = `crew.preview.${port}`;
    const sentBack = Date.now() - Number(sessionStorage.getItem(mark) ?? 0) < SENT_BACK_WITHIN_MS;
    if (!tries && sentBack) {
      setError("Your browser did not keep the sign-in for this address. Allow cookies for it and try again.");
      return;
    }
    let gone = false;
    setError(null);
    actions.openPreview(port, path, tries > 0).then((reply) => {
      if (gone) return;
      if (reply.error || !reply.url) return setError(reply.error ?? "It could not be opened.");
      sessionStorage.setItem(mark, String(Date.now()));
      location.replace(reply.url);
    });
    return () => {
      gone = true;
    };
  }, [state.connected, port, path, tries, asks, framed]);
  const heading = framed
    ? `Port ${port} opens in its own tab`
    : closed
      ? `The tunnel to port ${port} is closed`
      : asks && state.connected
        ? `Open port ${port}?`
        : error
          ? `Port ${port} did not open`
          : `Opening port ${port}…`;
  const why = closed ? "You closed it in Crew." : asks ? `No session is running it. This sends a request for ${path} to that port on the Crew server.` : error;
  return (
    <div className="hosts">
      <header className="bar">
        <MenuButton />
      </header>
      <div className="focused-empty" role="status">
        <strong>{heading}</strong>
        {state.connected && !framed && why && (
          <>
            <span className="muted preview-why">{why}</span>
            <button type="button" className="btn" onClick={() => setTries(tries + 1)}>
              {closed ? "Open it again" : asks ? "Open it" : "Try again"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
