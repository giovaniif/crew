import { type PointerEvent, useEffect, useRef } from "react";

export function DrawOnShot({ shot, onDone, onCancel }: { shot: string; onDone(drawn: string): void; onCancel(): void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const last = useRef<[number, number] | null>(null);
  const clear = () => {
    const image = new Image();
    image.onload = () => {
      const board = canvas.current;
      if (!board) return;
      board.width = image.width;
      board.height = image.height;
      board.getContext("2d")?.drawImage(image, 0, 0);
    };
    image.src = shot;
  };
  useEffect(clear, [shot]);
  const at = (e: PointerEvent<HTMLCanvasElement>): [number, number] => {
    const board = e.currentTarget;
    const box = board.getBoundingClientRect();
    return [((e.clientX - box.left) * board.width) / box.width, ((e.clientY - box.top) * board.height) / box.height];
  };
  const stroke = (e: PointerEvent<HTMLCanvasElement>) => {
    const pen = e.currentTarget.getContext("2d");
    if (!pen || !last.current) return;
    const next = at(e);
    pen.strokeStyle = "#e5484d";
    pen.lineCap = "round";
    pen.lineWidth = Math.max(3, e.currentTarget.width / 300);
    pen.beginPath();
    pen.moveTo(...last.current);
    pen.lineTo(...next);
    pen.stroke();
    last.current = next;
  };
  return (
    <div className="browser-draw">
      <div className="browser-draw-bar">
        <button type="button" className="btn" onClick={clear}>
          Clear
        </button>
        <span className="spacer" />
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn-primary" onClick={() => onDone(canvas.current?.toDataURL("image/jpeg", 0.85) ?? shot)}>
          Add to comment
        </button>
      </div>
      <canvas
        ref={canvas}
        aria-label="Screenshot to draw on"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          last.current = at(e);
        }}
        onPointerMove={stroke}
        onPointerUp={() => {
          last.current = null;
        }}
      />
    </div>
  );
}
