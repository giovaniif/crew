import { useEffect, useState } from "react";

/** A text button that asks for a second click, for what cannot be undone. A
 *  double click's second click (detail 2) is not the second click asked for. */
export function ConfirmButton({ text, label, title, onConfirm }: { text: string; label: string; title: string; onConfirm(): void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(timer);
  }, [armed]);
  return (
    <button
      className="btn-text account-remove"
      aria-label={label}
      title={title}
      onClick={(e) => {
        if (armed && e.detail >= 2) return;
        setArmed(!armed);
        if (armed) onConfirm();
      }}
    >
      {armed ? `Click again to ${text.toLowerCase()}` : text}
    </button>
  );
}
