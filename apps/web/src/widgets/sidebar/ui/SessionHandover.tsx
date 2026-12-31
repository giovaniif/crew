import { type RefObject, useEffect, useState } from "react";
import { accountChoices, accountOf, type Choice, DEFAULT_ACCOUNT, ENGINES, effortFor } from "@/entities/engine";
import { type Actions, accountsOn, branchKey, homeOn, hostName, hostOnline, modelsOn, type State } from "@/entities/yard";
import { BranchPicker, FolderPicker, RunPicker } from "@/features/session-setup";
import { hostOf, type SessionMeta } from "@/shared/api";
import { AnchoredPopover, SelectPicker } from "@/shared/ui";

export function SessionHandover({
  anchor,
  session,
  state,
  actions,
  onClose,
}: {
  anchor: RefObject<HTMLButtonElement | null>;
  session: SessionMeta;
  state: State;
  actions: Actions;
  onClose(): void;
}) {
  const from = hostOf(session);
  const [host, setHost] = useState(from);
  const acrossHosts = host !== from;
  const sourceOnline = hostOnline(state, from);
  const destinationOnline = hostOnline(state, host);
  const catalog = modelsOn(state, host);
  const [choice, setChoice] = useState<Choice>({ engine: session.engine, model: session.model, effort: session.effort });
  const [account, setAccount] = useState(accountOf(session));
  const { engine, model } = choice;
  const [cwd, setCwd] = useState("");
  const [base, setBase] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const models = catalog[engine] ?? [];
  const accounts = accountChoices(accountsOn(state, host), engine);
  const selectedModel = models.find((entry) => entry.id === model);
  const busy = ["running", "needs_approval", "queued"].includes(session.status);
  const changed = acrossHosts || engine !== session.engine || account !== accountOf(session) || model !== session.model || choice.effort !== session.effort;
  const valid = !!selectedModel && accounts.some((entry) => entry.id === account);
  const chooseHost = (next: string) => {
    const nextCatalog = modelsOn(state, next);
    const nextEngine = nextCatalog[session.engine]?.length ? session.engine : (ENGINES.find((id) => nextCatalog[id]?.length) ?? session.engine);
    const available = nextCatalog[nextEngine] ?? [];
    const nextModel = available.find((entry) => entry.id === session.model) ?? available.find((entry) => entry.isDefault) ?? available[0];
    setHost(next);
    setChoice({ engine: nextEngine, model: nextModel?.id ?? "", effort: effortFor(nextModel, session.effort) });
    setAccount(next === from ? accountOf(session) : DEFAULT_ACCOUNT);
    setCwd("");
    setBase(null);
    setError("");
  };
  useEffect(() => {
    if (acrossHosts && cwd && destinationOnline) actions.loadBranches(cwd, host);
  }, [acrossHosts, cwd, host, destinationOnline]);
  const branches = state.branches[branchKey(host, cwd)];
  const sourceBranch = session.branch && branches?.branches?.includes(session.branch) ? session.branch : "";
  const startBase = base ?? sourceBranch;
  const folders = [
    ...new Set(
      Object.values(state.sessions)
        .filter((s) => hostOf(s) === host && !s.agent)
        .map((s) => s.repo || s.cwd),
    ),
  ];
  const destinations = ["local", ...state.hosts.map((h) => h.id)].filter((id) => id === from || hostOnline(state, id));
  const submit = async () => {
    if (!selectedModel || pending) return;
    const effort = effortFor(selectedModel, choice.effort);
    if (!acrossHosts) {
      actions.handoff(session.id, engine, model, effort, account);
      onClose();
      return;
    }
    setPending(true);
    setError("");
    const result = await actions.handoffToHost({ sessionId: session.id, host, cwd, engine, model, effort, account, base: startBase || undefined });
    setPending(false);
    if (result.error) setError(result.error);
    else onClose();
  };
  return (
    <AnchoredPopover anchor={anchor} label="Handover session" onClose={onClose}>
      <div className="handover">
        <p className="muted small">
          {acrossHosts
            ? "The new session gets a conversation brief. Files, attachments, and uncommitted edits stay on the source host."
            : "Continue in the same folder. The new session will appear under this one."}
        </p>
        <div className="handover-fields">
          {destinations.length > 1 && (
            <>
              <span className="muted">Host</span>
              <SelectPicker label="Host" value={host} onChange={chooseHost} options={destinations.map((value) => ({ value, label: hostName(state, value) }))} />
            </>
          )}
          <span className="muted">Runs with</span>
          <RunPicker
            state={state}
            host={host}
            value={choice}
            account={account}
            onChange={(next, id) => {
              setChoice(next);
              setAccount(id);
            }}
          />
          {acrossHosts && (
            <>
              <span className="muted">Folder</span>
              <FolderPicker
                host={host}
                home={homeOn(state, host)}
                workspace={state.workspace[host] || homeOn(state, host)}
                value={cwd}
                recent={folders}
                dirs={state.dirs}
                listDirs={actions.listDirs}
                createDir={actions.createDir}
                onChange={(path) => {
                  setCwd(path);
                  setBase(null);
                }}
                placeholder="Choose folder"
              />
              {branches?.current && (
                <>
                  <span className="muted">Branch</span>
                  <BranchPicker current={branches.current} branches={branches.branches ?? []} value={startBase} onChange={setBase} />
                </>
              )}
            </>
          )}
        </div>
        {busy && <p className="muted small">Stop the current turn or wait for it to finish before handing over.</p>}
        {acrossHosts && !destinationOnline && (
          <p className="muted small" role="status">
            {hostName(state, host)} is offline.
          </p>
        )}
        {error && (
          <p className="bad small" role="alert">
            {error}
          </p>
        )}
        <div className="popover-footer">
          <button type="button" className="btn-text" disabled={pending} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={pending || busy || !changed || !valid || !sourceOnline || !destinationOnline || (acrossHosts && (!cwd || !!branches?.missing))}
            onClick={submit}
          >
            {pending ? "Handing over…" : "Handover"}
          </button>
        </div>
      </div>
    </AnchoredPopover>
  );
}
