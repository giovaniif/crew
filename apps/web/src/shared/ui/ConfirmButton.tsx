import { useEffect, useState } from "react";
import { Icon } from "./Icon";

const ARMED_FOR_MS = 3000;

export function ConfirmButton({ text, label, title, icon, onConfirm }: { text: string; label: string; title: string; icon?: string; onConfirm(): void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), ARMED_FOR_MS);
    return () => clearTimeout(timer);
  }, [armed]);
  return (
    <button
      type="button"
      className={icon ? "picker-item menu-item danger" : "btn-text account-remove"}
      role={icon && "menuitem"}
      aria-label={armed ? `${label}, click again to confirm` : label}
      title={title}
      onClick={(event) => {
        const secondOfDoubleClick = event.detail >= 2;
        if (armed && secondOfDoubleClick) return;
        setArmed(!armed);
        if (armed) onConfirm();
      }}
    >
      {icon && <Icon d={icon} size={14} />}
      {armed ? `Click again to ${text.charAt(0).toLowerCase() + text.slice(1)}` : text}
    </button>
  );
}
