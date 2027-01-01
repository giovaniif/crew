import { type ReactNode, useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import { CLOSE } from "./icons";

const FOCUSABLE = "button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href], [tabindex='0']";

export function Dialog({
  title,
  label,
  icon,
  detail,
  footer,
  wide,
  onClose,
  children,
}: {
  title: ReactNode;
  label?: string;
  icon?: ReactNode;
  detail?: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  onClose(): void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const heading = useId();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement;
    const el = panel.current;
    if (el && !el.contains(document.activeElement))
      (el.querySelector<HTMLElement>("input:not(:disabled), textarea:not(:disabled)") ?? el).focus({ preventScroll: true });
    const key = (event: KeyboardEvent) => {
      if (document.querySelector("[data-anchored-panel]")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        close.current();
      } else if (event.key === "Tab" && el) {
        const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((item) => item.getClientRects().length);
        const edge = event.shiftKey ? items[0] : items[items.length - 1];
        if (document.activeElement === edge || document.activeElement === el) {
          event.preventDefault();
          (event.shiftKey ? items[items.length - 1] : items[0])?.focus();
        }
      }
    };
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        ref={panel}
        className={`modal dialog ${wide ? "dialog-wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        aria-labelledby={label ? undefined : heading}
        tabIndex={-1}
      >
        <header className="modal-head">
          {icon}
          <span className="dialog-title">
            <h2 id={heading}>{title}</h2>
            {detail && <span className="muted small">{detail}</span>}
          </span>
          <button type="button" className="btn-icon" aria-label="Close" onClick={onClose}>
            <Icon d={CLOSE} size={14} />
          </button>
        </header>
        <div className="dialog-body">{children}</div>
        {footer && <footer className="dialog-foot">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}
