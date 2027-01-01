import { useEffect, useMemo, useRef, useState } from "react";
import { cardStatus, describeSchedule, runsOf, scheduleProblem, usageCaps } from "@/entities/automation";
import { DEFAULT_ACCOUNT, effortFor, isAgentHome, loadChoice, metersFor, readRecent } from "@/entities/engine";
import { type Actions, branchKey, homeOn, hostName, hostOnline, modelsOn, type State, usageOn } from "@/entities/yard";
import { ConnectorPicker } from "@/features/connector-picker";
import { BranchPicker, FolderPicker, HostPicker, PermissionPicker, RunPicker } from "@/features/session-setup";
import { type Automation, type AutomationWindow, hostOf, type Permission, type Schedule } from "@/shared/api";
import { BackButton, Group, HeaderMenu, Icon, MenuAction, Page, PLAY, Row, SelectPicker, Switch } from "@/shared/ui";
import { useRunClock } from "../model/useRunClock";
import { RunList } from "./RunList";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const KINDS: { value: Schedule["kind"]; label: string }[] = [
  { value: "interval", label: "Every" },
  { value: "daily", label: "Every day" },
  { value: "weekly", label: "Every week" },
  { value: "manual", label: "Only when started" },
];

const percent = (text: string): number | null => (text.trim() === "" ? null : Number(text));

export function AutomationForm({ state, actions, host: host0, id }: { state: State; actions: Actions; host: string; id: string }) {
  const existing = id === "new" ? undefined : state.automations[host0]?.find((a) => a.id === id);
  const editing = !!existing;
  const [host, setHost] = useState(host0);
  const target = host === "local" || hostOnline(state, host) ? host : "local";
  const models = modelsOn(state, target);
  const home = homeOn(state, target);
  const workspace = state.workspace[target] || home;

  const [name, setName] = useState(existing?.name ?? "");
  const [prompt, setPrompt] = useState(existing?.prompt ?? "");
  const [cwd, setCwd] = useState(existing?.cwd ?? "");
  const [choice, setChoice] = useState(() =>
    existing ? { engine: existing.engine, model: existing.model, effort: existing.effort } : loadChoice(modelsOn(state, host0)),
  );
  const [permission, setPermission] = useState<Permission>(existing?.permission ?? "ask");
  const [base, setBase] = useState(existing?.base ?? "");
  const [kind, setKind] = useState<Schedule["kind"]>(existing?.schedule.kind ?? "daily");
  const [every, setEvery] = useState(String(existing?.schedule.kind === "interval" ? existing.schedule.every : 1));
  const [unit, setUnit] = useState<"minutes" | "hours">(existing?.schedule.kind === "interval" ? existing.schedule.unit : "hours");
  const [time, setTime] = useState(existing && "time" in existing.schedule ? existing.schedule.time : "09:00");
  const [day, setDay] = useState(existing?.schedule.kind === "weekly" ? existing.schedule.day : 1);
  const [limited, setLimited] = useState(!!existing?.window);
  const [start, setStart] = useState(existing?.window?.start ?? "21:00");
  const [end, setEnd] = useState(existing?.window?.end ?? "09:00");
  const [days, setDays] = useState<number[]>(existing?.window?.days ?? []);
  const [skip, setSkip] = useState(existing?.skipWhileRunning ?? true);
  const [fiveHour, setFiveHour] = useState(existing?.maxFiveHour == null ? "" : String(existing.maxFiveHour));
  const [week, setWeek] = useState(existing?.maxWeek == null ? "" : String(existing.maxWeek));
  const [mcp, setMcp] = useState<string[] | null>(existing ? (existing.mcp ?? null) : []);
  const [mcpTouched, setMcpTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const now = useRunClock(state.sessions);
  const runs = useMemo(() => (existing ? runsOf(state.sessions, host0, existing.id) : []), [state.sessions, host0, existing?.id]);

  useEffect(() => {
    if (editing) return;
    if (Object.values(models).some((l) => (l?.length ?? 0) > 0) && !models[choice.engine]?.some((m) => m.id === choice.model)) setChoice(loadChoice(models));
  }, [models, target]);
  useEffect(() => {
    if (!cwd && workspace && !editing) setCwd(workspace);
  }, [workspace]);
  const branchList = state.branches[branchKey(target, cwd)];
  useEffect(() => {
    if (cwd && state.connected) actions.loadBranches(cwd, target);
  }, [cwd, target, state.connected]);
  const isRepo = !!branchList?.current;

  const recent = useMemo(() => {
    const fromSessions = Object.values(state.sessions)
      .filter((s) => hostOf(s) === target && !s.agent && !isAgentHome(s.cwd))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((s) => s.repo || s.cwd);
    return [...new Set([...readRecent(target), ...fromSessions])].slice(0, 12);
  }, [state.sessions, target]);

  const caps = usageCaps(choice.engine, metersFor(choice.engine, usageOn(state, target)).length > 0);
  const schedule: Schedule =
    kind === "interval" ? { kind, every: Number(every), unit } : kind === "daily" ? { kind, time } : kind === "weekly" ? { kind, day, time } : { kind };
  const window: AutomationWindow | null = kind === "interval" && limited ? { start, end, ...(days.length ? { days } : {}) } : null;
  const problem =
    (!name.trim() && "Give it a name.") ||
    (!prompt.trim() && "Write the prompt it runs.") ||
    (!cwd && "Choose a folder.") ||
    scheduleProblem(schedule, window) ||
    ([caps.fiveHour && fiveHour, caps.week && week].some((t) => t && t.trim() !== "" && !(Number(t) >= 0 && Number(t) <= 100))
      ? "A usage limit is a percentage from 0 to 100."
      : null);

  const draft: Partial<Automation> = {
    ...(existing ? { id: existing.id } : {}),
    name,
    prompt,
    cwd,
    ...choice,
    effort: effortFor(
      models[choice.engine]?.find((m) => m.id === choice.model),
      choice.effort,
    ),
    permission,
    base,
    schedule,
    window,
    skipWhileRunning: skip,
    maxFiveHour: caps.fiveHour ? percent(fiveHour) : null,
    maxWeek: caps.week ? percent(week) : null,
    ...(!existing || mcpTouched ? { mcp: mcp ?? [] } : {}),
  };
  const written = JSON.stringify([name, prompt, cwd, choice, permission, base, schedule, window, skip, fiveHour, week, mcpTouched && mcp]);
  const opened = useRef(written);
  const changed = !editing || written !== opened.current;
  const leave = () => actions.go({ page: "automations" });

  const save = async () => {
    setSaving(true);
    setError(null);
    const r = await actions.saveAutomation(target, draft);
    setSaving(false);
    if (r.error) setError(r.error);
    else leave();
  };
  const enable = async (enabled: boolean) => {
    setError(null);
    const r = await actions.saveAutomation(host0, { id, enabled });
    if (r.error) setError(r.error);
  };
  const run = async () => {
    setStarting(true);
    setError(null);
    const r = await actions.runAutomation(host0, existing!.id);
    setStarting(false);
    if (r.error) setError(r.error);
  };
  const clock = (label: string, value: string, onChange: (next: string) => void) => (
    <input
      aria-label={label}
      className="field field-time"
      type="text"
      placeholder="HH:MM"
      maxLength={5}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
  const limit = (label: string, value: string, onChange: (next: string) => void) => (
    <>
      <input
        aria-label={label}
        className="field field-number"
        type="number"
        min={0}
        max={100}
        placeholder="Off"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <span className="muted">%</span>
    </>
  );

  return (
    <Page
      title={editing ? existing.name : "New automation"}
      back={<BackButton label="Automations" onClick={leave} />}
      action={
        existing && (
          <>
            <button type="button" className="btn" aria-label="Run now" disabled={starting || !hostOnline(state, host0)} onClick={() => void run()}>
              <Icon d={PLAY} size={13} />
              <span className="bar-label">{starting ? "Starting" : "Run now"}</span>
            </button>
            <Switch
              label={`Enabled: ${existing.name}`}
              on={existing.enabled}
              title={existing.enabled ? "On: runs on its schedule" : "Off: runs only when you start it"}
              disabled={!hostOnline(state, host0)}
              onChange={(enabled) => void enable(enabled)}
            />
            <HeaderMenu label="More for this automation">
              {() => (
                <MenuAction
                  confirm="Click again to delete"
                  title="Its runs stay as sessions"
                  onPick={() => {
                    actions.deleteAutomation(host0, existing.id);
                    leave();
                  }}
                >
                  Delete automation
                </MenuAction>
              )}
            </HeaderMenu>
          </>
        )
      }
    >
      {existing && <RunList name={existing.name} runs={runs} status={cardStatus(existing, runs, now)} state={state} actions={actions} now={now} />}
      <Group title="Task">
        <input
          className="field"
          aria-label="Automation name"
          value={name}
          autoFocus={!editing}
          onChange={(e) => setName(e.target.value)}
          placeholder="Name, such as Morning patrol"
        />
        <textarea
          className="field automation-prompt"
          aria-label="Prompt"
          rows={5}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="What each run should do"
        />
        <Row
          className="page-row-stack"
          label="Works in"
          title="Works in"
          detail={isRepo ? `A new worktree each run, cut from ${base || "the default branch"}` : "The folder itself, one run at a time"}
        >
          {editing
            ? state.hosts.length > 0 && <span className="muted small">{hostName(state, host0)}</span>
            : state.hosts.length > 0 && (
                <HostPicker
                  state={state}
                  value={target}
                  onChange={(h) => {
                    setHost(h);
                    setCwd("");
                    setBase("");
                  }}
                  onAddHost={() => actions.go({ page: "hosts" })}
                />
              )}
          <FolderPicker
            host={target}
            home={home}
            workspace={workspace}
            value={cwd}
            recent={recent}
            dirs={state.dirs}
            listDirs={actions.listDirs}
            createDir={actions.createDir}
            onChange={(f) => {
              setCwd(f);
              setBase("");
            }}
          />
          {isRepo && <BranchPicker current={branchList.current!} branches={branchList.branches ?? []} value={base} onChange={setBase} />}
        </Row>
        <Row className="page-row-stack" label="Runs with" title="Runs with">
          <RunPicker state={state} host={target} value={choice} onChange={setChoice} />
          <PermissionPicker engine={choice.engine} value={permission} onChange={setPermission} />
        </Row>
      </Group>
      <Group
        title="Schedule"
        footer={
          kind === "manual"
            ? "Start it with Run now, or from a script."
            : `${describeSchedule(schedule, window)}, in ${hostName(state, target)}'s time zone. A run missed while Crew was off starts once it is back.`
        }
      >
        <Row className="page-row-stack" label="Runs" title="Runs">
          <SelectPicker<Schedule["kind"]> label="Schedule type" value={kind} onChange={setKind} options={KINDS} />
          {kind === "interval" && (
            <>
              <input aria-label="Repeat every" className="field field-number" type="number" min={1} value={every} onChange={(e) => setEvery(e.target.value)} />
              <SelectPicker<"minutes" | "hours">
                label="Repeat unit"
                value={unit}
                onChange={setUnit}
                options={[
                  { value: "minutes", label: "minutes" },
                  { value: "hours", label: "hours" },
                ]}
              />
            </>
          )}
          {kind === "weekly" && <SelectPicker label="Day of the week" value={day} onChange={setDay} options={DAYS.map((label, value) => ({ value, label }))} />}
          {(kind === "daily" || kind === "weekly") && (
            <>
              <span className="muted">at</span>
              {clock("Time", time, setTime)}
            </>
          )}
        </Row>
        {kind === "interval" && (
          <Row
            title="Only between certain hours"
            below={
              limited && (
                <>
                  <div className="automation-window">
                    {clock("Window start", start, setStart)}
                    <span className="muted">to</span>
                    {clock("Window end", end, setEnd)}
                    <div className="day-picks" role="group" aria-label="Window start days">
                      {DAYS.map((d, i) => (
                        <button
                          type="button"
                          key={d}
                          className="btn-icon"
                          aria-label={`Window starts on ${d}`}
                          title={d}
                          aria-pressed={days.includes(i)}
                          onClick={() => setDays(days.includes(i) ? days.filter((x) => x !== i) : [...days, i].sort())}
                        >
                          {d[0]}
                        </button>
                      ))}
                    </div>
                  </div>
                  <span className="page-row-detail">
                    {days.length ? "On the days you picked, counted from when the window starts." : "Every day. Pick days to narrow it."}
                  </span>
                </>
              )
            }
          >
            <Switch label="Only between certain hours" on={limited} onChange={setLimited} />
          </Row>
        )}
      </Group>
      <Group title="Skip a run" footer={caps.note}>
        <Row title="While the last one is still going">
          <Switch label="Skip while the previous run is still going" on={skip} onChange={setSkip} />
        </Row>
        {caps.fiveHour && <Row title="When 5-hour usage is above">{limit("5-hour usage limit percent", fiveHour, setFiveHour)}</Row>}
        {caps.week && (
          <Row title={caps.weekLabel}>{limit(choice.engine === "grok" ? "Credit usage limit percent" : "Weekly usage limit percent", week, setWeek)}</Row>
        )}
      </Group>
      <ConnectorPicker
        state={state}
        actions={actions}
        host={target}
        engine={choice.engine}
        account={DEFAULT_ACCOUNT}
        value={mcp}
        who="Each run"
        onChange={(list) => {
          setMcp(list);
          setMcpTouched(true);
        }}
      />
      {(changed || error) && (
        <div className="page-save">
          <span className={`page-save-note small ${error ? "bad" : "muted"}`} role={error ? "alert" : "status"}>
            {error ?? problem}
          </span>
          <button type="button" className="btn-text" onClick={leave}>
            Cancel
          </button>
          <button type="button" className="btn-primary" disabled={!!problem || saving || !changed || !state.connected} onClick={() => void save()}>
            {saving ? "Saving" : editing ? "Save" : "Create automation"}
          </button>
        </div>
      )}
    </Page>
  );
}
