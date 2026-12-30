import { useState } from "react";
import { type Choice, loadChoice, loadDefaults, loadHost, saveDefaults, validChoice } from "@/entities/engine";
import { type Actions, hostName, modelsOn, type State } from "@/entities/yard";
import { useNotifySetting } from "@/features/notifications";
import { HostPicker, RunPicker } from "@/features/session-setup";
import { Group, Row, Segments, Switch } from "@/shared/ui";

export function GeneralSettings({ state, actions }: { state: State; actions: Actions }) {
  const notify = useNotifySetting();
  return (
    <>
      <NewSessionDefaults state={state} actions={actions} />
      <Group title="Notifications">
        <Row
          title="Tell me when I'm away"
          detail="Approvals, failures and turns that took a minute or more."
          below={notify.hint && <p role="status">{notify.hint}</p>}
        >
          <Switch label="Notifications" on={notify.on} onChange={() => void notify.toggle()} />
        </Row>
      </Group>
    </>
  );
}

function NewSessionDefaults({ state, actions }: { state: State; actions: Actions }) {
  const [saved, setSaved] = useState(() => loadDefaults("sessions"));
  const [problem, setProblem] = useState("");
  const known = (id: string) => id === "local" || !state.connected || state.hosts.some((h) => h.id === id);
  const host = saved && known(saved.host) ? saved.host : "local";
  const models = modelsOn(state, host);
  const choice = validChoice(models, saved?.choice ?? loadChoice(models, host));
  const ready = !!models[choice.engine]?.some((m) => m.id === choice.model);
  const keep = (next: { host: string; choice: Choice } | null) => {
    const ok = saveDefaults("sessions", next);
    setProblem(ok ? "" : "This browser did not keep the change.");
    if (ok) setSaved(next);
  };
  const fix = (id: string) => {
    const offered = modelsOn(state, id);
    keep({ host: id, choice: validChoice(offered, loadChoice(offered, id)) });
  };
  return (
    <Group title="New sessions">
      <Row
        className="page-row-stack"
        title="Start with"
        detail={saved ? "Every new session opens with these." : "Picks up the host, model and effort you used last."}
      >
        <Segments
          label="New sessions start with"
          value={saved ? "fixed" : "last"}
          options={[
            { value: "last", label: "Last used" },
            { value: "fixed", label: "Always the same" },
          ]}
          onChange={(mode) => (mode === "last" ? keep(null) : !saved && fix(known(loadHost()) ? loadHost() : "local"))}
        />
      </Row>
      {saved && (
        <>
          <Row title="Host">
            <HostPicker state={state} value={host} onChange={fix} onAddHost={() => actions.go({ page: "hosts" })} allowOffline />
          </Row>
          <Row title="Model">
            {ready ? (
              <RunPicker state={state} host={host} value={choice} onChange={(next) => keep({ host, choice: next })} />
            ) : (
              <span className="muted small">{hostName(state, host)} is not connected</span>
            )}
          </Row>
        </>
      )}
      {problem && (
        <p className="page-error" role="alert">
          {problem}
        </p>
      )}
    </Group>
  );
}
