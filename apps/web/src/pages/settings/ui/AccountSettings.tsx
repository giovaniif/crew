import { useEffect, useRef, useState } from "react";
import { DEFAULT_ACCOUNT, ENGINE_LABEL } from "@/entities/engine";
import { type Actions, accountsOn, hostName, hostOnline, type State, usageOn } from "@/entities/yard";
import { LoginDialog } from "@/features/engine-login";
import { Accounts } from "@/features/usage-meters";
import type { Engine } from "@/shared/api";
import { Dialog, SelectPicker } from "@/shared/ui";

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
  const [host, setHost] = useState(hosts[0] ?? "local");
  const [name, setName] = useState("");
  const [sent, setSent] = useState<string[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const errors = useRef(state.errorCount);
  const accounts = accountsOn(state, host);
  useEffect(() => {
    if (!sent || !state.error || state.errorCount === errors.current) return;
    setSent(null);
    setFailure(state.error);
    actions.dismissError();
  }, [state.errorCount]);
  useEffect(() => setSent(null), [state.connected]);
  useEffect(() => {
    const added = sent && accounts.find((a) => a.engine === engine && !sent.includes(a.id));
    if (added) onAdded(host, added.id);
  }, [sent, accounts]);
  const submit = () => {
    if (!name.trim() || sent || !hosts.length) return;
    errors.current = state.errorCount;
    setFailure(null);
    setSent(accounts.map((a) => a.id));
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
          <button type="button" className="btn-primary" disabled={!name.trim() || !!sent || !hosts.length} onClick={submit}>
            {sent ? "Adding…" : "Add and sign in"}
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
          <SelectPicker label="Host" value={host} onChange={setHost} options={hosts.map((id) => ({ value: id, label: hostName(state, id) }))} />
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
