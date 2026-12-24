// The "…" at the end of a session's or a mate's header: what is done now and
// then lives here, so the title keeps the room.
import { useRef, useState, type ReactNode } from "react";
import { AnchoredPopover } from "./AnchoredPopover";
import { Icon, MORE } from "./App";

export function HeaderMenu({ label, children }: { label: string; children(close: () => void): ReactNode }) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <button ref={anchor} className="btn-icon header-more" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon d={MORE} size={18} width={3} />
      </button>
      {open && (
        <AnchoredPopover anchor={anchor} label={label} variant="row-menu" onClose={close}>
          {children(close)}
        </AnchoredPopover>
      )}
    </>
  );
}

export function HeaderMenuItem({ icon, danger, className = "", onClick, children }: { icon: string; danger?: boolean; className?: string; onClick(): void; children: ReactNode }) {
  return (
    <button className={`picker-item menu-item ${danger ? "danger" : ""} ${className}`} role="menuitem" onClick={onClick}>
      <Icon d={icon} size={14} />
      {children}
    </button>
  );
}
