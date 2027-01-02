import { useState } from "react";
import { ARROW_LEFT, ARROW_RIGHT, COMMENT_ADD, CROSSHAIR, DEVTOOLS, DOTS, DRAW, Icon, IMPORT, OPEN_OUTSIDE, REFRESH, TUNNEL } from "@/shared/ui";

export const VIEWPORTS = [
  { label: "Fill the panel", width: 0 },
  { label: "Phone (390)", width: 390 },
  { label: "Tablet (768)", width: 768 },
];

function Tool({ label, icon, onClick, disabled, pressed }: { label: string; icon: string; onClick(): void; disabled?: boolean; pressed?: boolean }) {
  return (
    <button
      type="button"
      className={`btn-icon ${pressed ? "active" : ""}`}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={onClick}
      disabled={disabled}
    >
      <Icon d={icon} size={15} />
    </button>
  );
}

export function BrowserToolbar(props: {
  native: boolean;
  open: boolean;
  address: string;
  onAddress(value: string): void;
  onGo(): void;
  onBack(): void;
  onForward(): void;
  onReload(): void;
  grabbing: boolean;
  onGrab(): void;
  comments: number;
  commenting: boolean;
  onComments(): void;
  onDraw?(): void;
  onDevtools(): void;
  onExternal(): void;
  onImport(): void;
  zoom: number;
  onZoom(zoom: number): void;
  viewport: number;
  onViewport(width: number): void;
  onClear(): void;
}) {
  const [menu, setMenu] = useState(false);
  const pick = (act: () => void) => () => {
    setMenu(false);
    act();
  };
  return (
    <div className="browser-bar">
      <Tool label="Back" icon={ARROW_LEFT} onClick={props.onBack} disabled={!props.open} />
      <Tool label="Forward" icon={ARROW_RIGHT} onClick={props.onForward} disabled={!props.open} />
      <Tool label="Reload" icon={REFRESH} onClick={props.onReload} disabled={!props.open} />
      <form
        className="browser-address"
        onSubmit={(e) => {
          e.preventDefault();
          props.onGo();
        }}
      >
        <Icon d={TUNNEL} size={14} />
        <input
          aria-label="Address"
          value={props.address}
          onChange={(e) => props.onAddress(e.target.value)}
          placeholder={props.native ? "Search or enter URL" : "localhost:5173"}
          spellCheck={false}
        />
      </form>
      {props.native && (
        <button type="button" className="browser-import" onClick={props.onImport} disabled={!props.open}>
          <Icon d={IMPORT} size={14} />
          Import
        </button>
      )}
      <Tool label="Grab element" icon={CROSSHAIR} onClick={props.onGrab} disabled={!props.open} pressed={props.grabbing} />
      <Tool label={props.comments ? `Comments (${props.comments})` : "Comments"} icon={COMMENT_ADD} onClick={props.onComments} pressed={props.commenting} />
      {props.onDraw && <Tool label="Draw on screenshot" icon={DRAW} onClick={props.onDraw} disabled={!props.open} />}
      {props.native && <Tool label="Open DevTools" icon={DEVTOOLS} onClick={props.onDevtools} disabled={!props.open} />}
      <Tool label="Open in your browser" icon={OPEN_OUTSIDE} onClick={props.onExternal} disabled={!props.open} />
      <Tool label="Browser options" icon={DOTS} onClick={() => setMenu(!menu)} pressed={menu} />
      {menu && (
        <div className="browser-menu" role="menu">
          {props.native && (
            <>
              <div className="browser-zoom">
                <span>Zoom</span>
                <button type="button" aria-label="Zoom out" onClick={() => props.onZoom(props.zoom - 0.1)}>
                  −
                </button>
                <button type="button" aria-label="Reset zoom" onClick={() => props.onZoom(1)}>
                  {Math.round(props.zoom * 100)}%
                </button>
                <button type="button" aria-label="Zoom in" onClick={() => props.onZoom(props.zoom + 0.1)}>
                  +
                </button>
              </div>
              <hr />
            </>
          )}
          {VIEWPORTS.map(({ label, width }) => (
            <button type="button" role="menuitemradio" aria-checked={props.viewport === width} key={width} onClick={pick(() => props.onViewport(width))}>
              <span>{props.viewport === width ? "✓" : ""}</span>
              {label}
            </button>
          ))}
          {props.native && (
            <>
              <hr />
              <button type="button" role="menuitem" onClick={pick(props.onImport)} disabled={!props.open}>
                <span />
                Import cookies from a file…
              </button>
              <button type="button" role="menuitem" onClick={pick(props.onClear)} disabled={!props.open}>
                <span />
                Clear browsing data
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
