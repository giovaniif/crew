import { type ReactNode, useState } from "react";
import { APPEARANCE, CHECK, CHEVRON_RIGHT, GEAR, Icon, IMPORT_BOX, PLUS, UNDO_ZOOM, VIEWPORT, ZOOM_IN } from "@/shared/ui";
import type { BrowserSettings, Theme } from "../lib/settings";

export const VIEWPORTS = [
  { label: "Fill the panel", width: 0 },
  { label: "Phone · 390", width: 390 },
  { label: "Tablet · 768", width: 768 },
  { label: "Laptop · 1280", width: 1280 },
];

const THEMES: { value: Theme; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

export interface MenuProps {
  native: boolean;
  open: boolean;
  settings: BrowserSettings;
  onProfile(id: string): void;
  onNewProfile(name: string): void;
  onImport(): void;
  zoom: number;
  onZoom(zoom: number): void;
  onTheme(theme: Theme): void;
  viewport: number;
  onViewport(width: number): void;
  onSettings(): void;
  onClose(): void;
}

type Section = "import" | "appearance" | "viewport";

function Row({
  icon,
  label,
  onClick,
  checked,
  disabled,
  more,
}: {
  icon?: string;
  label: string;
  onClick(): void;
  checked?: boolean;
  disabled?: boolean;
  more?: boolean;
}) {
  return (
    <button type="button" className="browser-row" onClick={onClick} disabled={disabled} aria-pressed={checked} aria-expanded={more}>
      <span className="browser-row-icon">{icon && <Icon d={icon} size={16} width={1.8} />}</span>
      <span className="browser-row-label">{label}</span>
      {more !== undefined && <Icon d={CHEVRON_RIGHT} size={14} />}
    </button>
  );
}

export function BrowserMenu(props: MenuProps) {
  const [section, setSection] = useState<Section | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const desktopOnly = !props.native;
  const pick = (act: () => void) => () => {
    props.onClose();
    act();
  };
  const group = (id: Section, icon: string, label: string, children: ReactNode, disabled = false) => (
    <>
      <Row icon={icon} label={label} more={section === id} disabled={disabled} onClick={() => setSection(section === id ? null : id)} />
      {section === id && <div className="browser-sub">{children}</div>}
    </>
  );
  return (
    <div className="browser-menu">
      {props.settings.profiles.map((p) => (
        <Row
          key={p.id}
          icon={p.id === props.settings.profile ? CHECK : undefined}
          label={p.name}
          checked={p.id === props.settings.profile}
          disabled={desktopOnly}
          onClick={pick(() => props.onProfile(p.id))}
        />
      ))}
      <hr />
      {naming === null ? (
        <Row icon={PLUS} label="New Profile…" disabled={desktopOnly} onClick={() => setNaming("")} />
      ) : (
        <form
          className="browser-new-profile"
          onSubmit={(e) => {
            e.preventDefault();
            if (naming.trim()) pick(() => props.onNewProfile(naming.trim()))();
          }}
        >
          <input aria-label="Profile name" placeholder="Profile name" value={naming} onChange={(e) => setNaming(e.target.value)} />
          <button type="submit" className="btn-primary" disabled={!naming.trim()}>
            Create
          </button>
        </form>
      )}
      <hr />
      {group("import", IMPORT_BOX, "Import Cookies", <Row label="From a file…" disabled={!props.open} onClick={pick(props.onImport)} />, desktopOnly)}
      <hr />
      <div className="browser-row browser-zoom">
        <span className="browser-row-icon">
          <Icon d={ZOOM_IN} size={16} width={1.8} />
        </span>
        <span className="browser-row-label">Zoom</span>
        <button type="button" aria-label="Zoom out" disabled={desktopOnly} onClick={() => props.onZoom(props.zoom - 0.1)}>
          −
        </button>
        <span className="browser-zoom-value">{Math.round(props.zoom * 100)}%</span>
        <button type="button" aria-label="Zoom in" disabled={desktopOnly} onClick={() => props.onZoom(props.zoom + 0.1)}>
          +
        </button>
        <button type="button" aria-label="Reset zoom" disabled={desktopOnly || props.zoom === 1} onClick={() => props.onZoom(1)}>
          <Icon d={UNDO_ZOOM} size={14} />
        </button>
      </div>
      {group(
        "appearance",
        APPEARANCE,
        "Appearance",
        THEMES.map(({ value, label }) => (
          <Row
            key={value}
            icon={props.settings.theme === value ? CHECK : undefined}
            checked={props.settings.theme === value}
            label={label}
            onClick={pick(() => props.onTheme(value))}
          />
        )),
        desktopOnly,
      )}
      {group(
        "viewport",
        VIEWPORT,
        "Viewport Size",
        VIEWPORTS.map(({ label, width }) => (
          <Row
            key={width}
            icon={props.viewport === width ? CHECK : undefined}
            checked={props.viewport === width}
            label={label}
            onClick={pick(() => props.onViewport(width))}
          />
        )),
      )}
      <hr />
      <Row icon={GEAR} label="Browser Settings…" onClick={pick(props.onSettings)} />
    </div>
  );
}
