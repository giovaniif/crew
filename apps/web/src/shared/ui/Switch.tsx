export function Switch({
  label,
  on,
  onChange,
  disabled,
  title,
}: {
  label: string;
  on: boolean;
  onChange(next: boolean): void;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button type="button" className="switch" role="switch" aria-checked={on} aria-label={label} title={title} disabled={disabled} onClick={() => onChange(!on)}>
      <span className="switch-knob" />
    </button>
  );
}
