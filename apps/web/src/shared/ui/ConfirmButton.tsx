import { useEffect, useState } from "react";

export function ConfirmButton({
  children,
  confirm,
  label,
  title,
  disabled,
  onConfirm,
}: {
  children: string;
  confirm: string;
  label?: string;
  title?: string;
  disabled?: boolean;
  onConfirm(): void;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(timer);
  }, [armed]);
  return (
    <button
      type="button"
      className={`btn-text ${armed ? "danger" : ""}`}
      aria-label={armed ? undefined : label}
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
