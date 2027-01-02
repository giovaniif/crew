import { Icon, TUNNEL } from "@/shared/ui";

export interface Served {
  port: number;
  mine: boolean;
}

export function StartPage({ servers, native, onOpen }: { servers: Served[]; native: boolean; onOpen(port: number): void }) {
  return (
    <div className="browser-start">
      {servers.length > 0 && (
        <section>
          <h3>This workspace</h3>
          <div className="browser-cards">
            {servers.map(({ port, mine }) => (
              <button type="button" key={port} onClick={() => onOpen(port)}>
                <Icon d={TUNNEL} size={18} width={1.7} />
                <span>
                  <strong>localhost:{port}</strong>
                  <small>{mine ? "Started by this session" : "Running on this host"}</small>
                </span>
                <em>Live</em>
              </button>
            ))}
          </div>
        </section>
      )}
      <p>{native ? "Search or enter a URL above." : "Type the port of a dev server above."}</p>
    </div>
  );
}
