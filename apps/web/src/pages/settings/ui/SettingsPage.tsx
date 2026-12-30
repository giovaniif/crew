import { useState } from "react";
import type { Actions, State } from "@/entities/yard";
import type { Route } from "@/shared/config";
import { Icon, Page, PLUS, Tabs } from "@/shared/ui";
import { AccountSettings } from "./AccountSettings";
import { AddHost } from "./AddHost";
import { GeneralSettings } from "./GeneralSettings";
import { HostSettings } from "./HostSettings";
import { PhoneSettings } from "./PhoneSettings";
import { VoiceSettings } from "./VoiceSettings";

const SECTIONS = [
  { value: "general", label: "General", route: { page: "settings" } },
  { value: "accounts", label: "Accounts", route: { page: "subscriptions" } },
  { value: "hosts", label: "Hosts", route: { page: "hosts" } },
  { value: "voice", label: "Voice", route: { page: "settings", section: "voice" } },
  { value: "phone", label: "iPhone", route: { page: "settings", section: "phone" } },
] as const satisfies readonly { value: string; label: string; route: Route }[];

type Section = (typeof SECTIONS)[number]["value"];

function sectionOf(route: Route): Section {
  if (route.page === "subscriptions") return "accounts";
  if (route.page === "hosts") return "hosts";
  return (route.page === "settings" && route.section) || "general";
}

export function SettingsPage({ state, actions }: { state: State; actions: Actions }) {
  const section = sectionOf(state.route);
  const [adding, setAdding] = useState(false);
  return (
    <Page
      title="Settings"
      action={
        section === "hosts" && (
          <button type="button" className="btn" onClick={() => setAdding(true)}>
            <Icon d={PLUS} size={13} />
            Add host
          </button>
        )
      }
    >
      <Tabs label="Settings" value={section} tabs={SECTIONS} onChange={(value) => actions.go(SECTIONS.find((s) => s.value === value)!.route)} />
      {section === "general" && <GeneralSettings state={state} actions={actions} />}
      {section === "accounts" && <AccountSettings state={state} actions={actions} />}
      {section === "hosts" && <HostSettings state={state} actions={actions} />}
      {section === "voice" && <VoiceSettings state={state} actions={actions} />}
      {section === "phone" && <PhoneSettings state={state} />}
      {section === "hosts" && adding && (
        <AddHost
          actions={actions}
          hosts={state.hosts}
          error={state.error}
          errorCount={state.errorCount}
          connected={state.connected}
          onDone={() => setAdding(false)}
        />
      )}
    </Page>
  );
}
