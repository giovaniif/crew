import { useEffect, useState } from "react";
import { type Actions, hostName, type State } from "@/entities/yard";
import { ComputerSetup, ComputerView, computerPlace } from "@/features/computer";
import { MenuButton, SelectPicker } from "@/shared/ui";

export function ComputerPage({ state, actions }: { state: State; actions: Actions }) {
  const [shown, setShown] = useState<string | null>(null);
  const place = computerPlace(state, shown);
  const ready = place.kind === "ready" ? place.host : null;
  useEffect(() => {
    if (ready) setShown(ready);
  }, [ready]);
  const title = (
    <>
      <MenuButton />
      <h1>Computer</h1>
      {place.kind === "ready" && place.hosts.length > 1 && (
        <SelectPicker
          label="Computer"
          value={place.host}
          onChange={setShown}
          options={place.hosts.map((host) => ({ value: host, label: hostName(state, host) }))}
        />
      )}
    </>
  );
  if (place.kind === "ready") return <ComputerView key={place.host} state={state} host={place.host} title={title} />;
  return (
    <div className="computer-page">
      <header className="bar">{title}</header>
      <div className="computer-setups">
        {place.kind === "looking" && <p className="muted">Looking for a computer…</p>}
        {place.kind === "setup" && place.hosts.map((host) => <ComputerSetup key={host} host={host} state={state} actions={actions} />)}
        {place.kind === "needs-linux" && (
          <section className="computer-setup">
            <h2>{place.offline.length ? "No computer is connected" : "Your agents' computer runs on Linux"}</h2>
            <p className="muted">
              {place.offline.length
                ? `It runs on a Linux host, and ${place.offline.map((host) => hostName(state, host)).join(", ")} can't be reached right now. It shows here once the host is back.`
                : `${hostName(state, "local")} can't run it. Add a Linux server, and Crew sets the computer up there and shows it here.`}
            </p>
            <button type="button" className="btn-primary" onClick={() => actions.go({ page: "hosts" })}>
              {place.offline.length ? "Open hosts" : "Add a server"}
            </button>
          </section>
        )}
      </div>
    </div>
  );
}
