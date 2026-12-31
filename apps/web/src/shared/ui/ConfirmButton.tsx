import { useEffect, useState } from "react";

const ARMED_MS = 8000;

export function ConfirmButton({
  children,
  confirm,
  label,
  confirmLabel,
  title,
  disabled,
  onArmed,
  onConfirm,
}: {
  children: string;
  confirm: string;
  label?: string;
  confirmLabel?: string;
  title?: string;
  disabled?: boolean;
  onArmed?(armed: boolean): void;
  onConfirm(): void;
}) {
  const [armed, setState] = useState(false);
  const setArmed = (next: boolean) => {
    setState(next);
    onArmed?.(next);
  };
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), ARMED_MS);
    return () => clearTimeout(timer);
  }, [armed]);
  return (
    <button
      type="button"
      className={`btn-text ${armed ? "danger" : ""}`}
      aria-label={armed ? confirmLabel : label}
      title={title}
      disabled={disabled}
      onBlur={() => setArmed(false)}
      onClick={(event) => {
        if (armed && event.detail >= 2) return;
        setArmed(!armed);
        if (armed) onConfirm();
      }}
    >
      {armed ? confirm : children}
    </button>
  );
}
