// Settings is one place: its sections stay listed while the chosen one shows
// beside them. Hosts and Subscriptions keep their own addresses, which much of
// the app links to, and open here too.
import { useEffect, useRef, type ReactNode } from "react";
import { MenuButton } from "./App";
import type { Actions, Route } from "./store";

const SECTIONS: { title: string; route: Route }[] = [
  { title: "General", route: { page: "settings" } },
  { title: "Hosts", route: { page: "hosts" } },
  { title: "Subscriptions", route: { page: "subscriptions" } },
  { title: "Connectors", route: { page: "settings", section: "connectors" } },
  { title: "Voice", route: { page: "settings", section: "voice" } },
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
