import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Artifact } from "../protocol";
import { BoardDrawing } from "./BoardDrawing";
import { layoutBoard, type BoardLayout } from "./layout";
import type { Board } from "./model";

function useBoardLayout(artifact: Artifact) {
  const key = JSON.stringify([artifact.sessionId, artifact.id]);
  const previous = useRef<{ key: string; layout: BoardLayout } | undefined>(undefined);
  const layout = useMemo(() => {
    const { data } = artifact;
    if (!Array.isArray(data.nodes) || !Array.isArray(data.edges)) return undefined;
    return layoutBoard(data as Board, previous.current?.key === key ? previous.current.layout : undefined);
  }, [artifact.data, key]);
  useLayoutEffect(() => {
    previous.current = layout && { key, layout };
  }, [key, layout]);
  return layout;
}

export function BoardCard({ artifact }: { artifact: Artifact }) {
  const layout = useBoardLayout(artifact);
  if (!layout?.nodes.length) return null;
  return <div className="board-card-preview" aria-hidden="true">
    <BoardDrawing layout={layout} title={artifact.title} />
  </div>;
}

export function BoardView({ artifact }: { artifact: Artifact }) {
  const layout = useBoardLayout(artifact);
  const [style, setStyle] = useState<"sketch" | "clean">("sketch");
  const canvas = useRef<HTMLDivElement>(null);
  const centered = useRef(false);
  useLayoutEffect(() => {
    const area = canvas.current;
    if (!area || !layout?.nodes.length || centered.current) return;
    area.scrollLeft = (area.scrollWidth - area.clientWidth) / 2;
    centered.current = true;
  }, [layout]);
  if (!layout) return <p className="board-empty" role="status">This board has no graph to display.</p>;
  return <div className="board-artifact">
    <div className="board-tools" role="group" aria-label="Drawing style">
      <button className="btn btn-small" type="button" aria-pressed={style === "sketch"} onClick={() => setStyle("sketch")}>Sketch</button>
      <button className="btn btn-small" type="button" aria-pressed={style === "clean"} onClick={() => setStyle("clean")}>Clean</button>
    </div>
    <div className="board-scroll" ref={canvas} tabIndex={0} role="region" aria-label="Architecture diagram">
      <BoardDrawing layout={layout} title={artifact.title} style={style} />
    </div>
  </div>;
}
