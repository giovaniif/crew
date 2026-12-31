import { type ReactNode, useEffect, useRef } from "react";
import type { Actions } from "@/entities/yard";
import type { Route } from "@/shared/config";
import { GAUGE, Icon, MenuButton, MIC, PLUG, SERVER, SLIDERS } from "@/shared/ui";

const SECTIONS: { title: string; icon: string; route: Route }[] = [
  { title: "General", icon: SLIDERS, route: { page: "settings" } },
  { title: "Hosts", icon: SERVER, route: { page: "hosts" } },
  { title: "Subscriptions", icon: GAUGE, route: { page: "subscriptions" } },
  { title: "Connectors", icon: PLUG, route: { page: "settings", section: "connectors" } },
  { title: "Voice", icon: MIC, route: { page: "settings", section: "voice" } },
];

const sectionOf = (route: Route) => (route.page === "settings" ? (route.section ?? "general") : route.page);

export function SettingsShell({ route, actions, children }: { route: Route; actions: Actions; children: ReactNode }) {
  const nav = useRef<HTMLElement>(null);
  const section = sectionOf(route);
  useEffect(() => {
    nav.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [section]);
  return (
    <div className="settings-shell">
      <div className="settings-side">
        <header className="bar">
          <MenuButton />
          <h1>Settings</h1>
        </header>
        <nav ref={nav} className="settings-nav" aria-label="Settings sections">
          {SECTIONS.map(({ title, icon, route: target }) => (
            <button
              type="button"
              key={title}
              className="settings-nav-item"
              aria-current={sectionOf(target) === section ? "page" : undefined}
              onClick={() => actions.go(target)}
            >
              <Icon d={icon} size={15} />
              {title}
            </button>
          ))}
        </nav>
      </div>
      {children}
    </div>
  );
}
