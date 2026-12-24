import { useEffect, useState } from "react";
import type { Actions, State } from "@/entities/yard";
import { MenuButton } from "@/shared/ui";

const SENT_BACK_WITHIN_MS = 5000;

export function PreviewPage({ state, actions, port, path }: { state: State; actions: Actions; port: number; path: string }) {
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const closed = !!state.previews?.ports.some((p) => p.port === port && p.closed) && !tries;
  useEffect(() => {
    if (!state.connected || closed) return;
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
  }, [state.connected, port, path, tries, closed]);
  const heading = closed ? `The tunnel to port ${port} is closed` : error ? `Port ${port} did not open` : `Opening port ${port}…`;
  return (
    <div className="hosts">
      <header className="bar">
        <MenuButton />
      </header>
      <div className="focused-empty" role="status">
        <strong>{heading}</strong>
        {(closed || error) && (
          <>
            <span className="muted">{closed ? "You closed it in Crew." : error}</span>
            <button type="button" className="btn" onClick={() => setTries(tries + 1)}>
              {closed ? "Open it again" : "Try again"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
