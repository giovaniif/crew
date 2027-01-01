import { Icon } from "./Icon";
import { useArmed } from "./useArmed";

export function MenuAction({ children, icon, confirm, title, onPick }: { children: string; icon?: string; confirm?: string; title?: string; onPick(): void }) {
  const [armed, setArmed] = useArmed();
  return (
    <button
      type="button"
      className={`picker-item menu-item ${confirm ? "danger" : ""}`}
      role="menuitem"
      title={title}
      onBlur={() => setArmed(false)}
      onClick={(event) => {
        if (armed && event.detail >= 2) return;
        if (confirm && !armed) setArmed(true);
        else onPick();
      }}
    >
      {icon && <Icon d={icon} size={14} />}
      <span>{armed ? confirm : children}</span>
    </button>
  );
}
