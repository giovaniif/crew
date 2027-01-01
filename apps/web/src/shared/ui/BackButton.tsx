import { Icon } from "./Icon";
import { CHEVRON_RIGHT } from "./icons";

export function BackButton({ label, onClick }: { label: string; onClick(): void }) {
  return (
    <>
      <button type="button" className="btn-text page-back" aria-label={`Back to ${label}`} onClick={onClick}>
        <span className="page-back-icon">
          <Icon d="M15 6l-6 6 6 6" size={16} />
        </span>
        <span className="page-back-label">{label}</span>
      </button>
      <span className="muted page-back-mark" aria-hidden="true">
        <Icon d={CHEVRON_RIGHT} size={12} />
      </span>
    </>
  );
}
