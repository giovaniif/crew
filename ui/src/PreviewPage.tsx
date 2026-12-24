import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { MenuButton } from "./App";
import { previewHref } from "./preview";
import type { Actions, State } from "./store";

/** The preview address of the session being read, null where `localhost` is
 *  not this Crew's machine (another host's session). */
export const PreviewUrl = createContext<string | null>(null);

export function WebLink({ href, children }: { href: string; children: ReactNode }) {
  const preview = previewHref(useContext(PreviewUrl), href);
  return <a href={preview ?? href} title={preview ? "Runs on the Crew server; opens here" : undefined} target="_blank" rel="noopener noreferrer">{children}</a>;
}

/** Code that is only an address is often how an agent names its dev server. */
export function CodeSpan({ text }: { text: string }) {
  const preview = previewHref(useContext(PreviewUrl), text);
  return preview ? <WebLink href={text}><code>{text}</code></WebLink> : <code>{text}</code>;
}

/** Where a preview sends a browser it does not know: being here means signed
 *  in to Crew, so yardd gives it a way in and it goes straight back. */
export function PreviewPage({ state, actions, port, path }: { state: State; actions: Actions; port: number; path: string }) {
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!state.connected) return;
    // A browser that keeps no cookie would be sent back here for ever.
    const mark = `crew.preview.${port}`;
    if (!tries && Date.now() - Number(sessionStorage.getItem(mark) ?? 0) < 5000) {
      setError("Your browser did not keep the sign-in for this address. Allow cookies for it and try again.");
      return;
    }
    let gone = false;
    setError(null);
    actions.openPreview(port, path).then((r) => {
      if (gone) return;
      if (r.error || !r.url) return setError(r.error ?? "It could not be opened.");
      sessionStorage.setItem(mark, String(Date.now()));
      location.replace(r.url);
    });
    return () => { gone = true; };
  }, [state.connected, port, path, tries]);
  return (
    <main className="pane">
      <header className="bar"><MenuButton /></header>
      <div className="focused-empty" role="status">
        <strong>{error ? `Port ${port} did not open` : `Opening port ${port}…`}</strong>
        {error && <span className="muted">{error}</span>}
        {error && <button className="btn" onClick={() => setTries(tries + 1)}>Try again</button>}
      </div>
    </main>
  );
}
