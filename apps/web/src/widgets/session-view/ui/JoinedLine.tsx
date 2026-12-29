import { useRef, useState } from "react";
import { threadTitle } from "@/entities/agent";
import type { SlackPlace } from "@/shared/api";
import { AnchoredPopover } from "@/shared/ui";

export function JoinedLine({
  why,
  targets,
  disabled,
  onMove,
}: {
  why: string;
  targets: SlackPlace[];
  disabled: boolean;
  onMove(to?: string): Promise<{ error?: string }>;
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [moving, setMoving] = useState(false);
  const [error, setError] = useState("");
  const move = async (to?: string) => {
    setOpen(false);
    setMoving(true);
    setError("");
    const reply = await onMove(to);
    setMoving(false);
    if (reply.error) setError(reply.error);
  };
  return (
    <div className="joined-line">
      <span>Added to this conversation: {why}</span>
      <button
        ref={anchor}
        type="button"
        className="btn-text note-link"
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled || moving}
        onClick={() => setOpen(true)}
      >
        {moving ? "Moving…" : "Move"}
      </button>
      {error && (
        <span className="error-line" role="alert">
          {error}
        </span>
      )}
      {open && (
        <AnchoredPopover anchor={anchor} label="Move this message" onClose={() => setOpen(false)}>
          <div className="popover-heading">
            <strong>Move this message</strong>
          </div>
          <div className="choice-menu" role="menu" aria-label="Move this message">
            <button type="button" className="picker-item" role="menuitem" onClick={() => move()}>
              <span>To its own conversation</span>
            </button>
            {targets.map((place) => (
              <button key={place.key} type="button" className="picker-item" role="menuitem" onClick={() => move(place.sessionId)}>
                <span>{threadTitle(place).subject}</span>
              </button>
            ))}
          </div>
        </AnchoredPopover>
      )}
    </div>
  );
}
