import { useState } from "react";
import { CLOSE, HeaderMenuItem, Icon, TRASH } from "@/shared/ui";

const focusOnce = (button: HTMLButtonElement | null) => button?.focus();

export function DeleteItems({ worktree, onConfirm }: { worktree: boolean; onConfirm(removeWorktree: boolean): void }) {
  const [asking, setAsking] = useState(false);
  const answer = (event: { detail: number }, removeWorktree: boolean) => {
    const secondOfDoubleClick = event.detail >= 2;
    if (!secondOfDoubleClick) onConfirm(removeWorktree);
  };
  if (!asking) {
    return (
      <HeaderMenuItem className="danger" icon={TRASH} onClick={() => setAsking(true)}>
        Delete…
      </HeaderMenuItem>
    );
  }
  return (
    <div className="delete-ask" role="group" aria-label="Delete this session?">
      <p className="small muted">Delete this session? This can't be undone.</p>
      <button type="button" className="picker-item menu-item danger" role="menuitem" ref={focusOnce} onClick={(e) => answer(e, false)}>
        <Icon d={TRASH} size={14} />
        Delete session
      </button>
      {worktree && (
        <button type="button" className="picker-item menu-item danger" role="menuitem" onClick={(e) => answer(e, true)}>
          <Icon d={TRASH} size={14} />
          Delete and remove worktree
        </button>
      )}
      <HeaderMenuItem icon={CLOSE} onClick={() => setAsking(false)}>
        Keep it
      </HeaderMenuItem>
    </div>
  );
}
