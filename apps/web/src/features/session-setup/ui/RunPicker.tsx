import { useRef, useState } from "react";
import {
  accountChoices,
  accountName,
  type Choice,
  DEFAULT_ACCOUNT,
  ENGINE_NAME,
  EngineIcon,
  effortFor,
  metersFor,
  modelGroups,
  modelLabel,
  modelName,
  modelsForAccount,
  pickerEngines,
  STANDARD_SPEED,
  usageForAccount,
} from "@/entities/engine";
import { stateText } from "@/entities/host";
import { accountsOn, modelsOn, type State, usageOn } from "@/entities/yard";
import type { Engine, ModelInfo } from "@/shared/api";
import { capitalize } from "@/shared/lib";
import { AnchoredPopover, CHECK, CHEVRON_DOWN, Icon, Segments } from "@/shared/ui";

const FILTER_FROM = 12;

export interface RunPickerProps {
  state: State;
  host: string;
  value: Choice;
  account?: string;
  accounts?: Partial<Record<Engine, string>>;
  onChange(next: Choice, account: string): void;
  speed?: { value: string; onChange(value: string): void; nextTurn?: boolean };
  handoff?: { blocked: boolean; onConfirm(next: Choice, account: string): void };
  locked?: boolean;
  onManage?(): void;
}

export function RunPicker(props: RunPickerProps) {
  const { state, host, value, account, onChange, handoff } = props;
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const models = modelsOn(state, host);
  const known = accountsOn(state, host);
  const name = modelName(models, value.engine, value.model);
  const current = models[value.engine]?.find((m) => m.id === value.model);
  const effort = current?.efforts.length ? capitalize(value.effort) : "";
  const named = account !== undefined && accountChoices(known, value.engine).length > 1 ? accountName(known, value.engine, account) : "";
  const summary = [name, effort, named && `${named} account`].filter(Boolean).join(", ");
  return (
    <div className="picker run-picker">
      <button
        type="button"
        ref={anchor}
        className="btn-quiet model-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Model ${summary}`}
        title={summary}
        onClick={() => setOpen(!open)}
      >
        <span className="model-provider" aria-hidden="true">
          <EngineIcon engine={value.engine} size={14} />
        </span>
        <span className="model-trigger-label">{name}</span>
        {effort && <span className="run-trigger-effort muted">{effort}</span>}
        {named && <span className="run-trigger-account muted">{named}</span>}
        <span className="muted run-trigger-chevron">
          <Icon d={CHEVRON_DOWN} size={12} />
        </span>
      </button>
      {open && (
        <AnchoredPopover anchor={anchor} label="Model, account and effort" variant="run-panel" onClose={() => setOpen(false)}>
          <RunPanel {...props} onChange={onChange} handoff={handoff} onDone={() => setOpen(false)} />
        </AnchoredPopover>
      )}
    </div>
  );
}

function RunPanel(props: RunPickerProps & { onDone(): void }) {
  const { state, host, value, account, handoff, onChange, onDone } = props;
  const models = modelsOn(state, host);
  const listed = pickerEngines(models);
  const engines = listed.includes(value.engine) ? listed : [value.engine, ...listed];
  const [engine, setEngine] = useState<Engine>(value.engine);
  const [filter, setFilter] = useState("");
  const [pending, setPending] = useState<{ choice: Choice; account: string } | null>(null);
  const [refused, setRefused] = useState(false);
  const here = engine === value.engine;
  const chosenAccount = here ? account : (props.accounts?.[engine] ?? DEFAULT_ACCOUNT);
  const list = modelsForAccount(models[engine] ?? [], account === undefined ? undefined : chosenAccount, here ? value.model : undefined);
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = list.filter((m) => {
    const names = `${m.name} ${m.id} ${modelLabel(m, true)}`.toLowerCase();
    return words.every((word) => names.includes(word));
  });
  const model = here ? list.find((m) => m.id === value.model) : undefined;
  const speeds =
    here && engine === "codex" && props.speed && model?.serviceTiers?.length
      ? [STANDARD_SPEED, ...model.serviceTiers.filter((tier) => tier.id !== STANDARD_SPEED.id)]
      : [];

  const apply = (choice: Choice, nextAccount: string) => {
    const moves = choice.engine !== value.engine || nextAccount !== account;
    const blocked = Boolean(props.locked && !handoff && account !== undefined && moves);
    setRefused(blocked);
    if (blocked) return false;
    if (handoff && moves) setPending({ choice, account: nextAccount });
    else onChange(choice, nextAccount);
    return true;
  };
  const pickModel = (m: ModelInfo) => {
    if (!apply({ engine, model: m.id, effort: effortFor(m, value.effort) }, chosenAccount ?? DEFAULT_ACCOUNT)) return;
    const settled = !m.efforts.length && !(props.speed && m.serviceTiers?.length);
    if (settled && !(handoff && !here)) onDone();
  };
  const pickAccount = (id: string) => {
    const offered = modelsForAccount(models[engine] ?? [], id);
    const next = (here && offered.find((m) => m.id === value.model)) || offered.find((m) => m.isDefault) || offered[0];
    if (next) apply({ engine, model: next.id, effort: effortFor(next, value.effort) }, id);
  };

  if (pending && handoff)
    return (
      <div className="run-handoff" role="group" aria-label="Confirm hand-off">
        <strong>Continue on {modelName(models, pending.choice.engine, pending.choice.model)}?</strong>
        <p className="muted">
          A new session starts in this folder with a summary of this one
          {pending.account !== DEFAULT_ACCOUNT && `, on the ${accountName(accountsOn(state, host), pending.choice.engine, pending.account)} account`}.
        </p>
        {handoff.blocked && <p className="warn small">Stop the running turn to hand off.</p>}
        <div className="run-handoff-actions">
          <button type="button" className="btn-text" autoFocus onClick={() => setPending(null)}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={handoff.blocked}
            onClick={() => {
              handoff.onConfirm(pending.choice, pending.account);
              onDone();
            }}
          >
            Hand off
          </button>
        </div>
      </div>
    );

  return (
    <>
      <div className="run-engines" role="tablist" aria-label="Engine">
        {engines.map((e) => (
          <button
            type="button"
            key={e}
            className="btn-icon run-engine"
            role="tab"
            aria-selected={e === engine}
            aria-label={ENGINE_NAME[e]}
            title={ENGINE_NAME[e]}
            onClick={() => {
              setEngine(e);
              setFilter("");
            }}
          >
            <EngineIcon engine={e} size={15} />
            {e === engine && <span>{ENGINE_NAME[e]}</span>}
          </button>
        ))}
      </div>
      {account !== undefined && <AccountRows state={state} host={host} engine={engine} selected={chosenAccount} onPick={pickAccount} />}
      {list.length > FILTER_FROM && (
        <input
          className="picker-filter"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing && matches[0]) pickModel(matches[0]);
          }}
          placeholder="Filter models"
          aria-label="Filter models"
          spellCheck={false}
        />
      )}
      <div className="run-models" role="menu" aria-label={`${ENGINE_NAME[engine]} models`}>
        {modelGroups(engine, matches).map((group) => (
          <div key={group.id} role="group" aria-label={group.name || undefined}>
            {group.name && <div className="run-label">{group.name}</div>}
            {group.models.map((m) => {
              const selected = here && m.id === value.model;
              return (
                <button type="button" key={m.id} className="picker-item run-option" role="menuitemradio" aria-checked={selected} onClick={() => pickModel(m)}>
                  <span className="run-option-name">{engine === "opencode" ? modelLabel(m) : m.name}</span>
                  {selected && <Icon d={CHECK} size={13} />}
                </button>
              );
            })}
          </div>
        ))}
        {matches.length === 0 && (
          <div className="picker-empty">{words.length ? `No models match “${filter}”.` : `${ENGINE_NAME[engine]} is not ready here.`}</div>
        )}
      </div>
      {model && model.efforts.length > 0 && (
        <div className="run-setting">
          <span className="run-label">Effort</span>
          <Segments
            label="Effort"
            value={value.effort}
            options={model.efforts.map((e) => ({ value: e, label: capitalize(e) }))}
            onChange={(next) => onChange({ ...value, effort: next }, account ?? DEFAULT_ACCOUNT)}
          />
        </div>
      )}
      {speeds.length > 0 && props.speed && (
        <div className="run-setting">
          <span className="run-label">Speed</span>
          <Segments
            label="Codex speed"
            value={speeds.find((tier) => tier.id === props.speed?.value)?.id ?? STANDARD_SPEED.id}
            options={speeds.map((tier) => ({ value: tier.id, label: tier.name, title: tier.description }))}
            onChange={props.speed.onChange}
          />
          {props.speed.nextTurn && <span className="muted small run-note">From the next turn</span>}
        </div>
      )}
      {refused && (
        <p className="warn small" role="status">
          Stop the running turn to switch.
        </p>
      )}
      {(!here && handoff) || props.onManage ? (
        <div className="run-foot">
          <span className="muted small">{!here && handoff ? "Starts a new session" : ""}</span>
          {props.onManage && (
            <button
              type="button"
              className="btn-text"
              onClick={() => {
                onDone();
                props.onManage?.();
              }}
            >
              Manage accounts
            </button>
          )}
        </div>
      ) : null}
    </>
  );
}

function AccountRows({ state, host, engine, selected, onPick }: { state: State; host: string; engine: Engine; selected?: string; onPick(id: string): void }) {
  const choices = accountChoices(accountsOn(state, host), engine);
  if (choices.length < 2) return null;
  const usage = usageOn(state, host);
  return (
    <div className="run-accounts" role="menu" aria-label={`${ENGINE_NAME[engine]} accounts`}>
      {choices.map((a) => {
        const login = a.id === DEFAULT_ACCOUNT ? state.engines[host]?.[engine] : state.engines[host]?.accounts?.[a.id];
        const used = Math.max(-1, ...metersFor(engine, usageForAccount(usage, engine, a.id)).map((m) => m.percent));
        const picked = a.id === selected;
        const who = login?.account || (login && login.loggedIn !== false ? stateText(login) : "");
        const detail = login?.loggedIn === false ? "Needs sign-in" : used >= 0 ? `${Math.round(used)}% used` : "";
        return (
          <button
            type="button"
            key={a.id}
            className="picker-item run-option"
            role="menuitemradio"
            aria-checked={picked}
            aria-label={[a.name, who, detail].filter(Boolean).join(", ")}
            onClick={() => onPick(a.id)}
          >
            <span className="run-option-name">
              {a.name}
              <small className="muted">{who}</small>
            </span>
            {detail && <small className={login?.loggedIn === false ? "warn" : "muted"}>{detail}</small>}
            {picked && <Icon d={CHECK} size={13} />}
          </button>
        );
      })}
    </div>
  );
}
