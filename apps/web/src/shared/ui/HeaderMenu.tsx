import { type ReactNode, useRef, useState } from "react";
import { AnchoredPopover } from "./AnchoredPopover";
import { Icon } from "./Icon";
import { MORE } from "./icons";

export function HeaderMenu({ label, children }: { label: string; children(close: () => void): ReactNode }) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <button
        type="button"
        ref={anchor}
        className="btn-icon header-more"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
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

const focusOnce = (button: HTMLButtonElement | null) => button?.focus();

export function HeaderMenuItem({
  icon,
  className = "",
  focused,
  onClick,
  children,
}: {
  icon: string;
  className?: string;
  focused?: boolean;
  onClick(event: { detail: number }): void;
  children: ReactNode;
}) {
  return (
    <button type="button" ref={focused ? focusOnce : undefined} className={`picker-item menu-item ${className}`} role="menuitem" onClick={onClick}>
      <Icon d={icon} size={14} />
      {children}
    </button>
  );
}
