import { type Actions, hostName, type State } from "@/entities/yard";
import { CopyButton } from "@/shared/ui";

const marked = (lines: string[], mark: string) => lines.find((line) => line.startsWith(mark))?.slice(mark.length);

export function ComputerSetup({ host, state, actions }: { host: string; state: State; actions: Actions }) {
  const machine = hostName(state, host);
  const setup = state.computerInstalls[host];
  const command = setup && !setup.running ? marked(setup.lines, "@@password ") : undefined;
  const lines = setup?.lines.filter((line) => line && !line.startsWith("@@")) ?? [];
  if (setup?.running)
    return (
      <section className="computer-setup" aria-busy="true">
        <h2>Setting up the computer on {machine}…</h2>
        <p className="muted">This takes a few minutes. You can leave this page.</p>
        {lines.length > 0 && (
          <pre className="install-log" aria-live="polite">
            {lines.slice(-6).join("\n")}
          </pre>
        )}
      </section>
    );
  if (command)
    return (
      <section className="computer-setup">
        <h2>{machine} asks for your password</h2>
        <p className="muted">Run this in a terminal on {machine}. It sets everything up.</p>
        <div className="copy-line">
          <code>{command}</code>
          <CopyButton text={command} label="Copy command" />
        </div>
        <button type="button" className="btn-primary" onClick={() => actions.checkHost(host)}>
          Check again
        </button>
      </section>
    );
  const failed = setup?.ok === false;
  return (
    <section className="computer-setup">
      <h2>{failed ? `The setup on ${machine} did not finish` : "Give your agents a computer"}</h2>
      <p className={failed ? "warn" : "muted"}>
        {failed
          ? (marked(setup.lines, "@@fail ") ?? "Something went wrong.")
          : `A desktop with a browser, files and a terminal. You can watch it and sign in to sites for them. Crew installs Chrome and a small desktop on ${machine}.`}
      </p>
      {failed && lines.length > 0 && <pre className="install-log">{lines.slice(-6).join("\n")}</pre>}
      <button type="button" className="btn-primary" onClick={() => actions.installComputer(host)}>
        {failed ? "Try again" : `Set up on ${machine}`}
      </button>
    </section>
  );
}
