import { useCallback, useEffect, useRef, useState } from "react";
import { accountName, ENGINE_LABEL } from "@/entities/engine";
import { type Actions, accountsOn, type State } from "@/entities/yard";
import type { RtkRow, RtkSavings } from "@/shared/api";
import { Group, Row } from "@/shared/ui";
import { type Sum, share, tokens, total } from "../model/savings";

const figures = (sum: Sum) =>
  `${sum.commands} ${sum.commands === 1 ? "command" : "commands"} · ${tokens(sum.input)} tokens before rtk, ${tokens(sum.output)} after`;

export function SavingsSettings({ state, actions }: { state: State; actions: Actions }) {
  const [savings, setSavings] = useState<RtkSavings>();
  const [problem, setProblem] = useState("");
  const ask = useRef(actions.rtkSavings);
  ask.current = actions.rtkSavings;
  const load = useCallback(() => {
    setProblem("");
    ask.current().then(setSavings, (e: Error) => setProblem(e.message));
  }, []);
  useEffect(() => {
    if (state.connected) load();
  }, [state.connected, load]);
  if (problem) {
    return (
      <p className="page-note" role="alert">
        {problem}{" "}
        <button type="button" className="btn-text" onClick={load}>
          Try again
        </button>
      </p>
    );
  }
  if (!savings) return <p className="page-note">Counting…</p>;
  if (!savings.installed) return <p className="page-note">rtk is not installed on this machine, so there is nothing to count.</p>;
  if (!savings.rows.length) return <p className="page-note">Nothing yet. Savings appear after an agent runs commands through rtk.</p>;
  const all = total(savings.rows);
  const name = (row: RtkRow) =>
    row.engine ? `${ENGINE_LABEL[row.engine]} · ${accountName(accountsOn(state, "local"), row.engine, row.account)}` : "Terminals and earlier use";
  return (
    <>
      <Group title="Total">
        <Row title={`${tokens(all.saved)} tokens saved (${share(all)})`} detail={figures(all)} />
      </Group>
      <Group title="By subscription">
        {savings.rows.map((row) => (
          <Row key={`${row.engine}/${row.account}`} title={name(row)} detail={figures(row)}>
            <span>
              {tokens(row.saved)} saved ({share(row)})
            </span>
          </Row>
        ))}
      </Group>
      <p className="page-note">rtk's estimate for the command output it shortened. It is not your plan's whole token use. Counts this machine only.</p>
    </>
  );
}
