import { useArmed } from "./useArmed";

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
  const [armed, setArmed] = useArmed(onArmed);
  return (
    <button
      type="button"
      className={`btn-text ${armed ? "danger" : ""}`}
      aria-label={armed ? (confirmLabel ?? (label && `${confirm}: ${label}`)) : label}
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
