import { useEffect, useId, useRef, useState } from "react";
import type { Actions } from "@/entities/yard";
import type { HostEntry } from "@/shared/api";
import { Dialog } from "@/shared/ui";
import { HOST_NAME_LIMIT, isAddress, nameFromDestination } from "../lib/addHost";

export function AddHost(props: { actions: Actions; hosts: HostEntry[]; error: string | null; errorCount: number; connected: boolean; onDone(): void }) {
  const { actions, hosts, error, errorCount, connected, onDone } = props;
  const [destination, setDestination] = useState("");
  const [name, setName] = useState("");
  const [port, setPort] = useState("47717");
  const [more, setMore] = useState(false);
  const [sent, setSent] = useState<string[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const errors = useRef(errorCount);
  useEffect(() => {
    if (sent && error && errorCount !== errors.current) {
      setFailure(error);
      actions.dismissError();
    }
    setSent(null);
  }, [errorCount, connected]);
  useEffect(() => {
    if (sent && hosts.some((h) => !sent.includes(h.id))) onDone();
  }, [sent, hosts]);
  const direct = isAddress(destination);
  const finalName = (name.trim() || nameFromDestination(destination)).trim();
  const tooLong = Array.from(finalName).length > HOST_NAME_LIMIT;
  useEffect(() => {
    if (tooLong) setMore(true);
  }, [tooLong]);
  const nameNote = useId();
  const ready = finalName && !tooLong && destination.trim();
  const submit = () => {
    if (!ready || sent) return;
    errors.current = errorCount;
    setFailure(null);
    actions.addHost(
      direct
        ? { name: finalName, kind: "direct", url: destination.trim() }
        : { name: finalName, kind: "ssh", destination: destination.trim(), remotePort: Number(port) || 47717 },
    );
    setSent(hosts.map((h) => h.id));
  };
  return (
    <Dialog
      title="Add a host"
      onClose={onDone}
      footer={
        <>
          {!more && (
            <button type="button" className="btn-text" onClick={() => setMore(true)}>
              Options
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="btn-text" onClick={onDone}>
            Cancel
          </button>
          <button type="button" className="btn-primary dialog-submit" disabled={!ready || !!sent} onClick={submit}>
            {sent ? "Adding…" : `Add ${finalName || "host"}`}
          </button>
        </>
      }
    >
      <label className="form-field">
        <span>Address</span>
        <input
          className="field"
          autoFocus
          type="text"
          placeholder="user@machine or https://machine"
          aria-label="SSH destination or https address"
          value={destination}
          onChange={(e) => setDestination(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          spellCheck={false}
        />
        <span className="form-hint">
          A machine you can ssh into without a password: Crew can be installed on it from here. Or the https address of one that already runs Crew.
        </span>
      </label>
      {failure && (
        <p className="bad small" role="alert">
          {failure}
        </p>
      )}
      {more && (
        <label className="form-field">
          <span>Name</span>
          <input
            className="field"
            type="text"
            aria-label="Name"
            placeholder={nameFromDestination(destination) || "devbox"}
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={tooLong || undefined}
            aria-describedby={tooLong ? nameNote : undefined}
            spellCheck={false}
          />
          {tooLong && (
            <span id={nameNote} className="bad small">
              {name.trim() ? "" : "The name from the address is too long. "}Use {HOST_NAME_LIMIT} characters or fewer.
            </span>
          )}
        </label>
      )}
      {more && !direct && (
        <label className="form-field">
          <span>Remote port</span>
          <input
            className="field"
            type="text"
            inputMode="numeric"
            aria-label="Remote port"
            value={port}
            onChange={(e) => setPort(e.target.value.replace(/\D/g, ""))}
          />
        </label>
      )}
    </Dialog>
  );
}
