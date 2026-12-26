import { useState } from "react";
import { type Actions, accountsOn, hostName, hostOnline, type State, usageOn } from "@/entities/yard";
import { LoginDialog } from "@/features/engine-login";
import { Subscriptions } from "@/features/usage-meters";
import type { Engine } from "@/shared/api";
import { MenuButton } from "@/shared/ui";

export function SubscriptionsPage({ state, actions }: { state: State; actions: Actions }) {
  const [login, setLogin] = useState<{ host: string; engine: Engine; account: string } | null>(null);
  return (
    <div className="hosts">
      <header className="bar">
        <MenuButton />
        <h1>Subscriptions</h1>
      </header>
      <div className="scroll">
        <div className="focused-page">
          <p className="muted">Your accounts and usage, across all hosts</p>
          <Subscriptions
            sources={["local", ...state.hosts.map((h) => h.id)].map((host) => ({
              host,
              name: hostName(state, host),
              online: hostOnline(state, host),
              usage: usageOn(state, host),
              accounts: accountsOn(state, host),
              engines: state.engines[host],
            }))}
            onManage={(host) => actions.go({ page: "hosts", ...(host ? { host } : {}), tab: "engines" })}
            onSignIn={(host, engine, account) => setLogin({ host, engine, account })}
            onSignOut={actions.signOut}
            onRemove={(host, account) => actions.removeAccount(host, account)}
          />
        </div>
      </div>
      {login && <LoginDialog state={state} actions={actions} {...login} onClose={() => setLogin(null)} />}
    </div>
  );
}
