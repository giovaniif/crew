import { useEffect, useState } from "react";
import type { Actions, State } from "@/entities/yard";
import { newId } from "../lib/newId";

export function usePendingAdd({
  op,
  ids,
  state,
  actions,
  onAdded,
}: {
  op: "host.add" | "account.add";
  ids: string[];
  state: State;
  actions: Actions;
  onAdded(id: string): void;
}) {
  const [before, setBefore] = useState<string[] | null>(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const reset = () => {
    setBefore(null);
    setPending(false);
    setFailure(null);
  };
  useEffect(() => {
    if (!pending || !state.error || state.errorFor !== op) return;
    reset();
    setFailure(state.error);
    actions.dismissError();
  }, [state.errorCount]);
  useEffect(() => {
    if (state.connected) setPending(false);
  }, [state.connected]);
  const added = newId(before, ids);
  useEffect(() => {
    if (added) onAdded(added);
  }, [added]);
  const start = () => {
    setFailure(null);
    setBefore(ids);
    setPending(true);
  };
  return { pending, failure, start, reset };
}
