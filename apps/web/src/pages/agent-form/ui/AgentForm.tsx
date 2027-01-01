import { useEffect, useMemo, useRef, useState } from "react";
import { AGENT_NAME_MAX, agentHost, cleanName, handleFor, moveNote, nameProblem, onHost } from "@/entities/agent";
import { accountChoices, DEFAULT_ACCOUNT, effortFor, isAgentHome, loadChoice, readRecent } from "@/entities/engine";
import { type Actions, accountsOn, homeOn, hostName, hostOnline, modelsOn, type State } from "@/entities/yard";
import { ConnectorPicker } from "@/features/connector-picker";
import { AgentFaceButton } from "@/features/edit-agent";
import { FolderPicker, HostPicker, PermissionPicker, RunPicker } from "@/features/session-setup";
import { SlackSetup, slackConnection } from "@/features/slack-setup";
import { type Agent, hostOf, type Permission } from "@/shared/api";
import { BackButton, CLOSE, Group, HeaderMenu, Icon, MenuAction, Page, Row, SLACK_MARK } from "@/shared/ui";

export function AgentForm({ state, actions, agent }: { state: State; actions: Actions; agent: Agent }) {
  const [host, setHost] = useState(() => agentHost(agent));
  const models = modelsOn(state, host);
  const home = homeOn(state, host);
  const workspace = state.workspace[host] || home;
  const online = hostOnline(state, host);
  const [name, setName] = useState(agent.name);
  const [about, setAbout] = useState(agent.about);
  const [instructions, setInstructions] = useState(agent.instructions);
  const [memory, setMemory] = useState(agent.memory);
  const memoryBase = useRef(agent.memory);
  useEffect(() => {
    if (memory === memoryBase.current) setMemory(agent.memory);
    memoryBase.current = agent.memory;
  }, [agent.memory]);
  const [cwd, setCwd] = useState(agent.cwd);
  const [permission, setPermission] = useState<Permission>(agent.permission);
  const [choice, setChoice] = useState(() => (agent.model ? { engine: agent.engine, model: agent.model, effort: agent.effort } : loadChoice(models)));
  const [picked, setPicked] = useState(agent.account ?? DEFAULT_ACCOUNT);
  const account = accountChoices(accountsOn(state, host), choice.engine).some((a) => a.id === picked) ? picked : DEFAULT_ACCOUNT;
  const [mcp, setMcp] = useState<string[] | null>(agent.mcp ?? null);
  const [mcpTouched, setMcpTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [slackOpen, setSlackOpen] = useState(false);
  useEffect(() => {
    const listed = models[choice.engine] ?? [];
    if (listed.some((m) => m.id === choice.model)) return;
    if (agent.model && !listed.length && host === agentHost(agent)) return;
    const first = listed.find((m) => m.isDefault) ?? listed[0];
    setChoice(first ? { engine: choice.engine, model: first.id, effort: first.defaultEffort ?? first.efforts[0] ?? "" } : loadChoice(models));
  }, [models]);
  const recent = useMemo(() => {
    const fromSessions = Object.values(state.sessions)
      .filter((s) => hostOf(s) === host && !s.agent && !isAgentHome(s.cwd))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((s) => s.repo || s.cwd);
    return [...new Set([...readRecent(host), ...fromSessions])].slice(0, 12);
  }, [state.sessions, host]);
  const pickHost = (next: string) => {
    if (next === host) return;
    setHost(next);
    setCwd("");
  };
  const neighbours = onHost(state.agents, host);
  const problem = nameProblem(name, neighbours, agent.id) ?? (!choice.model ? "Pick a model." : null);
  const written = JSON.stringify([name, about, instructions, cwd, permission, choice, account, host, mcpTouched && mcp]);
  const opened = useRef(written);
  const changed = written !== opened.current || memory !== memoryBase.current;
  const leave = () => actions.go({ page: "agent", id: agent.id });
  const save = async () => {
    setSaving(true);
    setError(null);
    const r = await actions.saveAgent({
      id: agent.id,
      name: cleanName(name),
      about,
      instructions,
      ...(memory !== memoryBase.current ? { memory } : {}),
      engine: choice.engine,
      model: choice.model,
      effort: effortFor(
        models[choice.engine]?.find((m) => m.id === choice.model),
        choice.effort,
      ),
      account,
      cwd,
      permission,
      host,
      ...(mcpTouched ? { mcp: mcp ?? [] } : {}),
    });
    setSaving(false);
    if (r.error) setError(r.error);
    else leave();
  };
  const remove = async () => {
    setError(null);
    const r = await actions.deleteAgent(agent.id);
    if (r.error) setError(r.error);
    else actions.go({ page: "agents" });
  };
  const slack = state.slack?.agentApps?.[agent.id];
  const inSlack = slack?.step === "ready";
  const named = (h: string) => hostName(state, h);
  const moving = moveNote(agent, host, named);
  const placeNote = [
    cwd ? "One writer at a time" : `A folder of its own${host === "local" ? "" : ` on ${named(host)}`}`,
    moving,
    !online && host !== "local" && `${named(host)} is offline, so changes can be saved once it is back.`,
  ]
    .filter(Boolean)
    .join(". ");
  return (
    <Page
      title="Edit"
      back={<BackButton label={agent.name} onClick={leave} />}
      action={
        <HeaderMenu label={`More for ${agent.name}`}>
          {(close) => (
            <MenuAction
              confirm={`Delete it${slack ? ", its Slack app" : ""} and its conversation`}
              onPick={() => {
                close();
                void remove();
              }}
            >
              Delete mate
            </MenuAction>
          )}
        </HeaderMenu>
      }
    >
      <div className="mate-head">
        <AgentFaceButton actions={actions} agent={agent} size="xl" />
        <div className="mate-identity">
          <input
            className="field field-bare mate-name"
            aria-label="Name"
            value={name}
            maxLength={AGENT_NAME_MAX + 8}
            onChange={(e) => setName(e.target.value)}
            placeholder="Mate name"
          />
          <textarea
            className="field field-bare"
            aria-label="What it is for"
            rows={1}
            value={about}
            maxLength={160}
            onChange={(e) => setAbout(e.target.value.replace(/\n/g, " "))}
            placeholder="What it is for, such as: reviews my pull requests"
          />
          <span className="page-row-detail">Mention it as @{handleFor(name, neighbours, agent.id)}</span>
        </div>
      </div>
      <Group title="Instructions">
        <textarea
          className="field automation-prompt"
          aria-label="Instructions"
          rows={6}
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
          placeholder="How it works: tone, what to check, what never to do"
        />
      </Group>
      <Group title="Memory">
        <textarea
          className="field automation-prompt"
          aria-label="Memory"
          rows={4}
          value={memory}
          onChange={(e) => setMemory(e.target.value)}
          placeholder="Facts it keeps in mind: names, conventions, where things live"
        />
      </Group>
      <Group title="Runs">
        <Row className="page-row-stack" label="Works in" title="Works in" detail={placeNote}>
          <HostPicker state={state} value={host} onChange={pickHost} onAddHost={() => actions.go({ page: "hosts" })} />
          <FolderPicker
            host={host}
            home={home}
            workspace={workspace}
            value={cwd}
            recent={recent}
            dirs={state.dirs}
            listDirs={actions.listDirs}
            createDir={actions.createDir}
            onChange={setCwd}
            placeholder="Its own folder"
          />
          {cwd && (
            <button type="button" className="btn-icon" aria-label="Use its own folder" title="Use its own folder" onClick={() => setCwd("")}>
              <Icon d={CLOSE} size={13} />
            </button>
          )}
        </Row>
        <Row
          className="page-row-stack"
          label="Runs with"
          title="Runs with"
          detail={permission === "full" ? "Full access: it runs anything without asking." : undefined}
        >
          <RunPicker
            state={state}
            host={host}
            value={choice}
            account={account}
            onChange={(next, id) => {
              setChoice(next);
              setPicked(id);
            }}
            onManage={() => actions.go({ page: "subscriptions" })}
          />
          <PermissionPicker engine={choice.engine} value={permission} onChange={setPermission} />
        </Row>
        <Row
          icon={<Icon d={SLACK_MARK} size={15} />}
          title="Slack"
          detail={
            inSlack
              ? `@${slack.handle || agent.handle}${slack.teamName ? ` in ${slack.teamName}` : ""} · ${slackConnection(slack)}`
              : slack
                ? "Setup is not finished"
                : "Gets a Slack app of its own that people can @mention"
          }
        >
          <button type="button" className="btn" onClick={() => setSlackOpen(true)}>
            {inSlack ? "Manage" : slack ? "Continue" : "Add to Slack"}
          </button>
        </Row>
      </Group>
      <ConnectorPicker
        state={state}
        actions={actions}
        host={host}
        engine={choice.engine}
        account={account}
        value={mcp}
        who={agent.name}
        onChange={(list) => {
          setMcp(list);
          setMcpTouched(true);
        }}
      />
      {(changed || error) && (
        <div className="page-save">
          <span className={`page-save-note small ${error || problem ? "bad" : "muted"}`} role={error || problem ? "alert" : undefined}>
            {error ?? problem ?? "Takes effect on its next message"}
          </span>
          <button type="button" className="btn-text" onClick={leave}>
            Cancel
          </button>
          <button type="button" className="btn-primary" disabled={!!problem || saving || !changed || !state.connected || !online} onClick={() => void save()}>
            {saving ? "Saving" : "Save"}
          </button>
        </div>
      )}
      {slackOpen && <SlackSetup state={state} actions={actions} agent={agent} onClose={() => setSlackOpen(false)} />}
    </Page>
  );
}
