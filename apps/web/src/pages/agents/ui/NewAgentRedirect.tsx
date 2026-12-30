import { useEffect } from "react";
import type { Actions, State } from "@/entities/yard";
import { BackButton, Page } from "@/shared/ui";
import { useNewAgent } from "../model/useNewAgent";

export function NewAgentRedirect({ state, actions }: { state: State; actions: Actions }) {
  const fresh = useNewAgent(state, actions);
  useEffect(() => {
    if (state.connected) void fresh.make();
  }, [state.connected]);
  if (!fresh.error) return null;
  return (
    <Page title="New mate" back={<BackButton label="Mates" onClick={() => actions.go({ page: "agents" })} />}>
      <p className="page-error" role="alert">
        {fresh.error}
      </p>
    </Page>
  );
}
