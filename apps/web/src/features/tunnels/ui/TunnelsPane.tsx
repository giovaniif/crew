import type { Actions, State } from "@/entities/yard";
import type { Previews, Tunnel } from "@/shared/api";
import { tunnelsOf } from "@/shared/lib";
import { Icon, TUNNEL } from "@/shared/ui";
import { tunnelUrl } from "../lib/tunnelUrl";

export function TunnelsPane({ sessionId, previews, state, actions }: { sessionId: string; previews: Previews; state: State; actions: Actions }) {
  const tunnels = tunnelsOf(previews);
  if (!tunnels.length) {
    return (
      <section aria-label="Tunnels" className="pane-body tunnels-pane">
        <div className="workspace-empty">
          <Icon d={TUNNEL} size={20} />
          <p>No dev server is running. Start one here and it shows up, to open in your browser.</p>
        </div>
      </section>
    );
  }
  const open = tunnels.filter((t) => t.open);
  const mine = tunnels.filter((t) => t.sessions.includes(sessionId));
  const others = tunnels.filter((t) => !t.sessions.includes(sessionId));
  const titleOf = (tunnel: Tunnel) => tunnel.sessions.map((id) => state.sessions[id]?.title).find(Boolean);
  const rows = (list: Tunnel[], named: boolean) => (
    <ul className="tunnels">
      {list.map((t) => (
        <TunnelRow key={t.port} tunnel={t} title={named ? titleOf(t) : undefined} url={tunnelUrl(previews, t.port)} actions={actions} />
      ))}
    </ul>
  );
  return (
    <section aria-label="Tunnels" className="pane-body tunnels-pane">
      <div className="workspace-summary">
        <strong>{open.length} open</strong>
        {open.length > 1 && (
          <button type="button" className="btn-text btn-small" onClick={() => open.forEach((t) => void actions.closePreview(t.port))}>
            Close all
          </button>
        )}
      </div>
      {mine.length > 0 && rows(mine, false)}
      {others.length > 0 && (
        <>
          <h3 className="muted small">Elsewhere</h3>
          {rows(others, true)}
        </>
      )}
      <p className="muted small">Closing cuts off every browser. The dev server keeps running.</p>
    </section>
  );
}

function TunnelRow({ tunnel, title, url, actions }: { tunnel: Tunnel; title?: string; url: string; actions: Actions }) {
  const { port, open, running } = tunnel;
  const says = open ? (running ? "Open" : "Open, nothing found running") : "Not open";
  const address = `localhost:${port}`;
  return (
    <li>
      <span className={`dot ${open ? "dot-running" : "dot-offline"}`} aria-hidden="true" />
      <span className="tunnel-text">
        <strong>
          {open ? (
            <a href={url} target="_blank" rel="noopener noreferrer">
              {address}
            </a>
          ) : (
            address
          )}
        </strong>
        <span className="muted small" title={title}>
          {says}
          {title && ` · ${title}`}
        </span>
      </span>
      {open ? (
        <button type="button" className="btn btn-small" aria-label={`Close the tunnel to port ${port}`} onClick={() => actions.closePreview(port)}>
          Close
        </button>
      ) : (
        <a
          className="btn btn-small"
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open the tunnel to port ${port}`}
          onClick={() => void actions.openPreview(port, "/", true)}
        >
          Open
        </a>
      )}
    </li>
  );
}
