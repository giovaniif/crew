import { type ReactNode, useRef, useState } from "react";
import { AnchoredPopover } from "./AnchoredPopover";
import { Icon } from "./Icon";
import { MORE } from "./icons";

export function MoreMenu({ label, children }: { label: string; children(close: () => void): ReactNode }) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <button
        type="button"
        ref={anchor}
        className="btn-icon"
        aria-label={label}
        title="More"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon d={MORE} size={18} />
      </button>
      {open && (
        <AnchoredPopover anchor={anchor} label={label} variant="row-menu" onClose={close}>
          {children(close)}
        </AnchoredPopover>
      )}
    </>
  );
}

export function MenuAction({ children, confirm, title, onPick }: { children: string; confirm?: string; title?: string; onPick(): void }) {
  const [armed, setArmed] = useState(false);
  return (
    <button
      type="button"
      className={`picker-item menu-item ${confirm ? "danger" : ""}`}
      role="menuitem"
      title={title}
      onClick={(event) => {
        if (armed && event.detail >= 2) return;
        if (confirm && !armed) setArmed(true);
        else onPick();
      }}
    >
      <span>{armed ? confirm : children}</span>
    </button>
  );
}
