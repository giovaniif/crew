import { useId, useState } from "react";
import { accountKey, accountText, type ConnectorAccount, newServerProblem, type Service } from "@/entities/connector";
import { Dialog, SelectPicker } from "@/shared/ui";

export function OwnServer({
  accounts,
  taken,
  onAdd,
  onClose,
}: {
  accounts: ConnectorAccount[];
  taken: Service[];
  onAdd(name: string, url: string, account: ConnectorAccount): void;
  onClose(): void;
}) {
  const form = useId();
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [where, setWhere] = useState(accounts[0] ? accountKey(accounts[0]) : "");
  const account = accounts.find((a) => accountKey(a) === where) ?? accounts[0];
  const problem =
    name || url
      ? (newServerProblem(name.trim(), url.trim(), account?.engine === "crew") ??
        (taken.some((s) => s.entries.some((e) => accountKey(e.account) === where && e.server.name.toLowerCase() === name.trim().toLowerCase()))
          ? "That account already has a connector with this name."
          : null))
      : null;
  const ready = !!account && !!name.trim() && !!url.trim() && !problem;
  const add = () => ready && onAdd(name.trim(), url.trim(), account);
  return (
    <Dialog
      title="Add your own server"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn-text" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form={form} className="btn-primary" disabled={!ready}>
            Add and sign in
          </button>
        </>
      }
    >
      <form
        id={form}
        className="dialog-form"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <p className="muted">Any remote MCP server that signs in with OAuth.</p>
        <label className="form-field">
          <span>Name</span>
          <input className="field" aria-label="Connector name" placeholder="tracker" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="form-field">
          <span>Address</span>
          <input className="field" aria-label="Connector address" placeholder="https://mcp.example.com" value={url} onChange={(e) => setUrl(e.target.value)} />
        </label>
        {accounts.length > 1 && (
          <div className="form-field">
            <span>Account</span>
            <SelectPicker
              label="Account for the new connector"
              value={where}
              onChange={setWhere}
              options={accounts.map((a) => ({ value: accountKey(a), label: accountText(a) }))}
            />
          </div>
        )}
        {problem && (
          <span className="form-hint" role="status">
            {problem}
          </span>
        )}
      </form>
    </Dialog>
  );
}
