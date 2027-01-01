import { useState } from "react";
import { DEFAULT_ACCOUNT, ENGINE_LABEL } from "@/entities/engine";
import { type Actions, accountsOn, hostName, hostOnline, type State, usageOn } from "@/entities/yard";
import { LoginDialog } from "@/features/engine-login";
import { Accounts } from "@/features/usage-meters";
import type { Engine } from "@/shared/api";
import { Dialog, SelectPicker } from "@/shared/ui";
import { usePendingAdd } from "../model/usePendingAdd";

export function AccountSettings({ state, actions }: { state: State; actions: Actions }) {
  const [login, setLogin] = useState<{ host: string; engine: Engine; account: string } | null>(null);
  const [adding, setAdding] = useState<Engine | null>(null);
  return (
    <>
      <Accounts
        sources={["local", ...state.hosts.map((h) => h.id)].map((host) => ({
          host,
          name: hostName(state, host),
          usage: usageOn(state, host),
          accounts: accountsOn(state, host),
          engines: state.engines[host],
          online: hostOnline(state, host),
        }))}
        onSignIn={(host, engine, account) => setLogin({ host, engine, account })}
        onSignOut={actions.signOut}
        onAdd={setAdding}
        onRemove={actions.removeAccount}
      />
      {adding && (
        <AddAccount
          state={state}
          actions={actions}
          engine={adding}
          onClose={() => setAdding(null)}
          onAdded={(host, account) => {
            setLogin({ host, engine: adding, account });
            setAdding(null);
          }}
        />
      )}
      {login && (
        <LoginDialog
          key={`${login.host}/${login.engine}/${login.account}`}
          state={state}
          actions={actions}
          host={login.host}
          engine={login.engine}
          account={login.account === DEFAULT_ACCOUNT ? undefined : login.account}
          onClose={() => setLogin(null)}
        />
      )}
    </>
  );
}

function AddAccount({
  state,
  actions,
  engine,
  onAdded,
  onClose,
}: {
  state: State;
  actions: Actions;
  engine: Engine;
  onAdded(host: string, account: string): void;
  onClose(): void;
}) {
  const hosts = ["local", ...state.hosts.map((h) => h.id)].filter((id) => hostOnline(state, id) && state.engines[id]?.[engine]?.installed);
  const [chosen, setChosen] = useState(hosts[0] ?? "local");
  const [name, setName] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const host = sentTo ?? (hosts.includes(chosen) ? chosen : (hosts[0] ?? "local"));
  const ids = accountsOn(state, host)
    .filter((a) => a.engine === engine)
    .map((a) => a.id);
  const { pending, failure, start, reset } = usePendingAdd({ op: "account.add", ids, state, actions, onAdded: (id) => onAdded(host, id) });
  const ready = !!name.trim() && hosts.includes(host) && state.connected && !pending;
  const submit = () => {
    if (!ready) return;
    setSentTo(host);
    start();
    actions.addAccount(host, engine, name.trim());
  };
  return (
    <Dialog
      title={`Add a ${ENGINE_LABEL[engine]} account`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn-text" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn-primary" disabled={!ready} onClick={submit}>
            {pending ? "Adding…" : "Add and sign in"}
          </button>
        </>
      }
    >
      <label className="form-field">
        <span>Name</span>
        <input
          className="field"
          autoFocus
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && !event.nativeEvent.isComposing && submit()}
          placeholder="Work"
          maxLength={40}
          spellCheck={false}
          autoComplete="off"
          aria-label="Account name"
        />
      </label>
      {hosts.length > 1 && (
        <div className="form-field">
          <span>Host</span>
          <SelectPicker
            label="Host"
            value={host}
            disabled={pending}
            onChange={(next) => {
              reset();
              setSentTo(null);
              setChosen(next);
            }}
            options={hosts.map((id) => ({ value: id, label: hostName(state, id) }))}
          />
        </div>
      )}
      {failure && (
        <p className="bad small" role="alert">
          {failure}
        </p>
      )}
    </Dialog>
  );
}
