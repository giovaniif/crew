import { useState } from "react";
import { ARROW_LEFT, ARROW_RIGHT, COMMENT_ADD, CROSSHAIR, DEVTOOLS, DOTS, DRAW, Icon, IMPORT_BOX, OPEN_OUTSIDE, RELOAD, TUNNEL } from "@/shared/ui";
import { BrowserMenu, type MenuProps } from "./BrowserMenu";

const DESKTOP = "available in the Crew desktop app";

function Tool({
  label,
  icon,
  onClick,
  disabled,
  pressed,
  width = 1.7,
}: {
  label: string;
  icon: string;
  onClick(): void;
  disabled?: boolean;
  pressed?: boolean;
  width?: number;
}) {
  return (
    <button type="button" className="browser-tool" aria-label={label} title={label} aria-pressed={pressed} onClick={onClick} disabled={disabled}>
      <Icon d={icon} size={17} width={width} />
    </button>
  );
}

export function BrowserToolbar(
  props: Omit<MenuProps, "onClose"> & {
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
    canDraw: boolean;
    onDraw(): void;
    onDevtools(): void;
    onExternal(): void;
  },
) {
  const [menu, setMenu] = useState(false);
  return (
    <div className="browser-bar">
      <Tool label="Back" icon={ARROW_LEFT} onClick={props.onBack} disabled={!props.open} />
      <Tool label="Forward" icon={ARROW_RIGHT} onClick={props.onForward} disabled={!props.open} />
      <Tool label="Reload" icon={RELOAD} onClick={props.onReload} disabled={!props.open} />
      <form
        className="browser-address"
        onSubmit={(e) => {
          e.preventDefault();
          props.onGo();
        }}
      >
        <Icon d={TUNNEL} size={15} width={1.7} />
        <input
          aria-label="Address"
          value={props.address}
          onChange={(e) => props.onAddress(e.target.value)}
          onFocus={(e) => e.target.select()}
          placeholder="Search or enter URL"
          spellCheck={false}
        />
      </form>
      <button
        type="button"
        className="browser-import"
        onClick={props.onImport}
        disabled={!props.native || !props.open}
        title={props.native ? "Import cookies from a file" : `Import: ${DESKTOP}`}
      >
        <Icon d={IMPORT_BOX} size={15} width={1.8} />
        <span>Import</span>
      </button>
      <Tool label="Grab page element" icon={CROSSHAIR} onClick={props.onGrab} disabled={!props.open} pressed={props.grabbing} />
      <span className="browser-comments">
        <Tool label="Comments" icon={COMMENT_ADD} onClick={props.onComments} pressed={props.commenting} />
        {props.comments > 0 && <span className="browser-count">{props.comments}</span>}
      </span>
      <Tool label="Draw on screenshot" icon={DRAW} onClick={props.onDraw} disabled={!props.open || !props.canDraw} />
      <Tool
        label={props.native ? "Open DevTools" : `DevTools: ${DESKTOP}`}
        icon={DEVTOOLS}
        onClick={props.onDevtools}
        disabled={!props.native || !props.open}
      />
      <Tool label="Open in default browser" icon={OPEN_OUTSIDE} onClick={props.onExternal} disabled={!props.open} />
      <Tool label="Browser options" icon={DOTS} width={2.8} onClick={() => setMenu(!menu)} pressed={menu} />
      {menu && (
        <>
          <button type="button" className="browser-dismiss" aria-label="Close the menu" onClick={() => setMenu(false)} />
          <BrowserMenu {...props} onClose={() => setMenu(false)} />
        </>
      )}
    </div>
  );
}
