import { useState } from "react";
import { CLOSE, HeaderMenuItem, Icon, TRASH } from "@/shared/ui";

export function DeleteItems({ title, worktree, onConfirm }: { title: string; worktree: boolean; onConfirm(removeWorktree: boolean): void }) {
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
      <p className="small muted">Delete “{title}”? This can't be undone.</p>
      <button type="button" className="picker-item menu-item danger" role="menuitem" onClick={(e) => answer(e, false)}>
        <Icon d={TRASH} size={14} />
        Delete session
      </button>
      {worktree && (
        <button type="button" className="picker-item menu-item danger" role="menuitem" onClick={(e) => answer(e, true)}>
          <Icon d={TRASH} size={14} />
          Delete and remove worktree
        </button>
      )}
      <HeaderMenuItem icon={CLOSE} focused onClick={() => setAsking(false)}>
        Keep it
      </HeaderMenuItem>
    </div>
  );
}
