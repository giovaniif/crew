// Settings is one place: its sections stay listed while the chosen one shows
// beside them. Hosts and Subscriptions keep their own addresses, which much of
// the app links to, and open here too.
import { useEffect, useRef, type ReactNode } from "react";
import { Icon, MenuButton } from "./App";
import type { Actions, Route } from "./store";

const SERVER = "M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01";
const SLIDERS = "M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4";
const GAUGE = "M4 18a9 9 0 1 1 16 0M12 14l4-5";
const PLUG = "M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0ZM12 18v4";
const MIC = "M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3ZM19 10v2a7 7 0 0 1-14 0v-2M12 19v3";
const SECTIONS: { title: string; icon: string; route: Route }[] = [
  { title: "General", icon: SLIDERS, route: { page: "settings" } },
  { title: "Hosts", icon: SERVER, route: { page: "hosts" } },
  { title: "Subscriptions", icon: GAUGE, route: { page: "subscriptions" } },
  { title: "Connectors", icon: PLUG, route: { page: "settings", section: "connectors" } },
  { title: "Voice", icon: MIC, route: { page: "settings", section: "voice" } },
];

const sectionOf = (route: Route) => (route.page === "settings" ? (route.section ?? "general") : route.page);

export function inSettings(route: Route): boolean {
  return route.page === "settings" || route.page === "hosts" || route.page === "subscriptions";
}

export function SettingsShell({ route, actions, children }: { route: Route; actions: Actions; children: ReactNode }) {
  const nav = useRef<HTMLElement>(null);
  const section = sectionOf(route);
  // On a phone the sections are a row that scrolls: keep the open one in sight.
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
          {SECTIONS.map((s) => {
            const current = sectionOf(s.route) === section;
            return (
              <button key={s.title} className="settings-nav-item" aria-current={current ? "page" : undefined} onClick={() => actions.go(s.route)}>
                <Icon d={s.icon} size={15} />
                {s.title}
              </button>
            );
          })}
        </nav>
      </div>
      {children}
    </div>
  );
}
