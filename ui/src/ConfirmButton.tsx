import { useEffect, useState } from "react";
import { Icon } from "./App";

/** A text button that asks for a second click, for what cannot be undone. A
 *  double click's second click (detail 2) is not the second click asked for. With an icon it is a row of a "…" menu. */
export function ConfirmButton({ text, label, title, icon, onConfirm }: { text: string; label: string; title: string; icon?: string; onConfirm(): void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(timer);
  }, [armed]);
  return (
    <button
      className={icon ? "picker-item menu-item danger" : "btn-text account-remove"}
      role={icon && "menuitem"}
      aria-label={label}
      title={title}
      onClick={(e) => {
        if (armed && e.detail >= 2) return;
        setArmed(!armed);
        if (armed) onConfirm();
      }}
    >
      {icon && <Icon d={icon} size={14} />}
      {armed ? `Click again to ${text.toLowerCase()}` : text}
    </button>
  );
}
