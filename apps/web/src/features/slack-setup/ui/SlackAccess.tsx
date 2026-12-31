import { useEffect, useMemo, useState } from "react";
import { PERMISSIONS } from "@/entities/engine";
import { matchingMembers } from "@/entities/slack";
import type { Actions } from "@/entities/yard";
import type { Agent, SlackAgentApp, SlackAppMember } from "@/shared/api";
import { ConfirmButton, Group, Row, SelectPicker } from "@/shared/ui";

function useSlackMembers(actions: Actions, agentId: string, started: boolean) {
  const [people, setPeople] = useState<SlackAppMember[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => {
    if (!started) return;
    let live = true;
    const load = async () => {
      let cursor = "";
      const seen = new Set<string>();
      const directory = new Map<string, SlackAppMember>();
      do {
        const page = await actions.slackAppPeople(agentId, cursor);
        if (!live) return;
        if (page.error || !page.people || seen.has(page.nextCursor)) return setStatus("error");
        seen.add(page.nextCursor);
        for (const person of page.people) directory.set(person.id, person);
        setPeople([...directory.values()]);
        cursor = page.nextCursor;
      } while (cursor);
      setStatus("ready");
    };
    void load();
    return () => {
      live = false;
    };
  }, [actions, agentId, started]);
  return { people, status };
}

export function SlackAccess({ agent, app, actions }: { agent: Agent; app: SlackAgentApp; actions: Actions }) {
  const [member, setMember] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [byId, setById] = useState(false);
  const [started, setStarted] = useState(false);
  const { people, status } = useSlackMembers(actions, agent.id, started);
  const matches = useMemo(() => (byId ? [] : matchingMembers(people, member)), [byId, people, member]);
  if (!app.allowed) return <p className="form-hint">Update this mate’s host to manage individual Slack permissions.</p>;
  const save = async (user: string, permission?: string) => {
    setBusy(true);
    setError("");
    const result = await actions.slackApp(permission ? "slack.app.allow" : "slack.app.disallow", { agentId: agent.id, user, permission });
    setBusy(false);
    if (result.error) setError(result.error);
    return !result.error;
  };
  const level = PERMISSIONS.find((p) => p.id === agent.permission)?.label;
  const add = async (id: string) => {
    if (await save(id, "plan")) setMember("");
  };
  const typing = !byId && !!member.trim();
  return (
    <Group
      title={`Who can use ${agent.name}`}
      hint={`Each person gets the lower of their level and the mate’s (${level}). Anyone else needs approval for tools.`}
      action={
        <button
          className="btn-text"
          type="button"
          disabled={busy}
          onClick={() => {
            setById(!byId);
            setMember("");
            setError("");
          }}
        >
          {byId ? "Search by name" : "Use member ID"}
        </button>
      }
      footer={app.allowed.some((p) => p.permission === "full") && "Full access can run commands with this mate’s credentials without asking."}
    >
      <form
        className="page-row field-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (!byId) return;
          const id = member.trim().toUpperCase();
          if (!/^[UW][A-Z0-9]{2,19}$/.test(id)) return setError("Paste a Slack member ID from the person’s Slack profile.");
          if (app.allowed?.some((p) => p.id === id)) return setError("Already listed. Change their permission below.");
          void add(id);
        }}
      >
        <input
          className="field"
          type={byId ? "text" : "search"}
          aria-label={byId ? "Slack member ID" : "Search Slack members"}
          placeholder={byId ? "Slack member ID, such as U0123ABCD" : "Add someone by name or @handle"}
          disabled={busy}
          autoComplete="off"
          spellCheck={false}
          value={member}
          onChange={(e) => {
            if (!byId) setStarted(true);
            setMember(e.target.value);
            setError("");
          }}
        />
        {byId && (
          <button className="btn-primary" type="submit" disabled={busy || !member.trim()}>
            {busy ? "Saving…" : "Add read-only"}
          </button>
        )}
      </form>
      {error && (
        <p className="page-error" role="alert">
          {error}
        </p>
      )}
      {typing &&
        matches.slice(0, 8).map((person) => (
          <Row
            key={person.id}
            title={person.name}
            detail={[person.realName !== person.name && person.realName, person.handle && `@${person.handle}`, person.id].filter(Boolean).join(" · ")}
          >
            {app.allowed?.some((p) => p.id === person.id) ? (
              <span className="small muted">Already added</span>
            ) : (
              <button className="btn" type="button" disabled={busy} aria-label={`Add ${person.name} read-only`} onClick={() => void add(person.id)}>
                Add read-only
              </button>
            )}
          </Row>
        ))}
      {typing && (status !== "ready" || !matches.length || matches.length > 8) && (
        <p className="page-row muted small" role="status">
          {status === "loading"
            ? "Searching Slack…"
            : status === "error"
              ? "Couldn’t load all members. Use a member ID instead."
              : matches.length
                ? `Showing 8 of ${matches.length}. Type more to narrow the list.`
                : "No matching members."}
        </p>
      )}
      <Row title={app.ownerName || "The installer"} detail="Installed it, so keeps the mate’s own permissions">
        <span className="small muted">{level}</span>
      </Row>
      {app.allowed.map((person) => (
        <Row key={person.id} title={person.name} detail={[person.name !== person.id && person.id, person.inherited && "Global"].filter(Boolean).join(" · ")}>
          <SelectPicker
            label={`Permission for ${person.id}`}
            value={person.permission}
            disabled={busy}
            onChange={(next) => void save(person.id, next)}
            options={PERMISSIONS.map((p) => ({ value: p.id, label: p.label }))}
          />
          <ConfirmButton confirm="Confirm" label={`Remove ${person.name}`} disabled={busy} onConfirm={() => void save(person.id)}>
            Remove
          </ConfirmButton>
        </Row>
      ))}
    </Group>
  );
}
