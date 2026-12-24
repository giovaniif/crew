import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Icon, MenuButton, TUNNEL } from "./App";
import { previewHref, tunnelsOf, type Previews, type Tunnel } from "./preview";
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
  // Closed on purpose: a tab left open must not open it again by itself.
  const closed = !!state.previews?.ports.some((p) => p.port === port && p.closed) && !tries;
  useEffect(() => {
    if (!state.connected || closed) return;
    // A browser that keeps no cookie would be sent back here for ever.
    const mark = `crew.preview.${port}`;
    if (!tries && Date.now() - Number(sessionStorage.getItem(mark) ?? 0) < 5000) {
      setError("Your browser did not keep the sign-in for this address. Allow cookies for it and try again.");
      return;
    }
    let gone = false;
    setError(null);
    actions.openPreview(port, path, tries > 0).then((r) => {
      if (gone) return;
      if (r.error || !r.url) return setError(r.error ?? "It could not be opened.");
      sessionStorage.setItem(mark, String(Date.now()));
      location.replace(r.url);
    });
    return () => { gone = true; };
  }, [state.connected, port, path, tries, closed]);
  return (
    <main className="pane">
      <header className="bar"><MenuButton /></header>
      <div className="focused-empty" role="status">
        <strong>{closed ? `The tunnel to port ${port} is closed` : error ? `Port ${port} did not open` : `Opening port ${port}…`}</strong>
        {(closed || error) && <span className="muted">{closed ? "You closed it in Crew." : error}</span>}
        {(closed || error) && <button className="btn" onClick={() => setTries(tries + 1)}>{closed ? "Open it again" : "Try again"}</button>}
      </div>
    </main>
  );
}

/** The workspace's Tunnels tab: what can be opened, what is open, and a way to
 *  close it. Every session's are here, this one's first, so none is out of reach. */
export function TunnelsPane({ sessionId, previews, state, actions }: { sessionId: string; previews: Previews; state: State; actions: Actions }) {
  const tunnels = tunnelsOf(previews);
  const open = tunnels.filter((t) => t.open);
  const rows = (list: Tunnel[], named: boolean) => (
    <ul className="tunnels">
      {list.map((t) => <TunnelRow key={t.port} tunnel={t} title={named ? t.sessions.map((id) => state.sessions[id]?.title).find(Boolean) : undefined} url={previews.url.replace("{port}", String(t.port))} actions={actions} />)}
    </ul>
  );
  const mine = tunnels.filter((t) => t.sessions.includes(sessionId));
  const others = tunnels.filter((t) => !t.sessions.includes(sessionId));
  return (
    <section aria-label="Tunnels" className="pane-body tunnels-pane">
      {tunnels.length ? (
        <>
          <div className="workspace-summary">
            <strong>{open.length} open</strong>
            {open.length > 1 && <button className="btn-text btn-small" onClick={() => open.forEach((t) => actions.closePreview(t.port))}>Close all</button>}
          </div>
          {mine.length > 0 && rows(mine, false)}
          {others.length > 0 && <><h3 className="muted small">Elsewhere</h3>{rows(others, true)}</>}
          <p className="muted small">Closing cuts off every browser. The dev server keeps running.</p>
        </>
      ) : (
        <div className="workspace-empty">
          <Icon d={TUNNEL} size={20} />
          <p>No dev server is running. Start one here and it shows up, to open in your browser.</p>
        </div>
      )}
    </section>
  );
}

function TunnelRow({ tunnel, title, url, actions }: { tunnel: Tunnel; title?: string; url: string; actions: Actions }) {
  const { port, open, running } = tunnel;
  const says = open ? (running ? "Open" : "Open, nothing found running") : "Not open";
  return (
    <li>
      <span className={`dot ${open ? "dot-running" : "dot-offline"}`} aria-hidden="true" />
      <span className="tunnel-text">
        <strong>{open ? <a href={url} target="_blank" rel="noopener noreferrer">localhost:{port}</a> : `localhost:${port}`}</strong>
        <span className="muted small" title={title}>{says}{title && ` · ${title}`}</span>
      </span>
      {open
        ? <button className="btn btn-small" aria-label={`Close the tunnel to port ${port}`} onClick={() => actions.closePreview(port)}>Close</button>
        : <OpenTunnel tunnel={tunnel} url={url} actions={actions} />}
    </li>
  );
}

function OpenTunnel({ tunnel: { port }, url, actions }: { tunnel: Tunnel; url: string; actions: Actions }) {
  return (
    <a
      className="btn btn-small" href={url} target="_blank" rel="noopener noreferrer" aria-label={`Open the tunnel to port ${port}`}
      // The link itself opens the tab, so no browser takes it for a pop-up;
      // this only lifts an earlier Close before the tab asks.
      onClick={() => { void actions.openPreview(port, "/", true); }}
    >Open</a>
  );
}
