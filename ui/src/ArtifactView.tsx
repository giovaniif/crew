import { useEffect, useRef, useState } from "react";
import { Icon } from "./App";
import { artifactKinds, type ArtifactViewProps } from "./artifactKinds";
import type { Artifact, ArtifactRef } from "./protocol";
import type { Actions } from "./store";

const expand = "M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5";
const collapse = "M4 9h5V4m11 5h-5V4m-6 16v-5H4m11 5v-5h5";
const close = "m6 6 12 12M18 6 6 18";

type ArtifactLoad = { artifact?: Artifact; error?: string };

export function useArtifact(reference: ArtifactRef, actions: Actions, retry = 0): ArtifactLoad {
  const { sessionId, id, revision } = reference;
  const identity = JSON.stringify([sessionId, id]);
  const key = JSON.stringify([identity, revision, retry]);
  const [result, setResult] = useState<{ identity: string; key: string; value: ArtifactLoad }>();
  useEffect(() => {
    let current = true;
    void actions.loadArtifact(sessionId, id, { revision }).then((value) => {
      if (current) setResult({ identity, key, value });
    });
    return () => {
      current = false;
    };
  }, [actions, sessionId, id, revision, identity, key]);
  if (result?.key === key) return result.value;
  return result?.identity === identity && result.value.artifact ? { artifact: result.value.artifact } : {};
}

function CardPreview({ reference, actions }: { reference: ArtifactRef; actions: Actions }) {
  const { artifact } = useArtifact(reference, actions);
  const Card = artifactKinds[reference.kind]?.Card;
  if (!artifact) return null;
  const text = typeof artifact.data.preview === "string" ? artifact.data.preview : "";
  if (!Card && !text) return null;
  return <div className="artifact-preview">{Card ? <Card artifact={artifact} /> : <p className="artifact-preview-text">{text}</p>}</div>;
}

export function ArtifactCard({
  reference,
  actions,
  selected,
  onOpen,
}: {
  reference: ArtifactRef;
  actions: Actions;
  selected?: boolean;
  onOpen(id: string, opener?: HTMLButtonElement): void;
}) {
  const renderer = artifactKinds[reference.kind];
  const label = renderer?.label ?? "Artifact";
  const details = reference.summary || (reference.revision > 1 ? `v${reference.revision}` : "");
  return (
    <article className={`artifact-card artifact-card-${reference.kind}${selected ? " artifact-card-selected" : ""}`}>
      <CardPreview reference={reference} actions={actions} />
      <div className="artifact-card-row">
        <span className="artifact-kind-icon">
          <Icon d={renderer?.icon ?? artifactKinds.markdown.icon} />
        </span>
        <div className="artifact-card-text">
          <div className="artifact-title" title={reference.title}>
            {reference.title}
          </div>
          <div className="artifact-summary" title={details}>
            {label}
            {details && ` · ${details}`}
          </div>
        </div>
        <button
          type="button"
          className="btn btn-small artifact-open"
          aria-label={`Open ${reference.title}`}
          onClick={(event) => onOpen(reference.id, event.currentTarget)}
        >
          Open
        </button>
      </div>
    </article>
  );
}

interface ViewProps {
  reference: ArtifactRef;
  previous?: ArtifactRef[];
  activity?: string;
  actions: Actions;
  openArtifact(id: string): void;
  onClose(): void;
  mode: "workspace" | "canvas" | "sheet";
  onExpand?(): void;
  onChat?(): void;
  chatOpen?: boolean;
  editPending?: boolean;
}

export function ArtifactView({ reference, previous, activity, actions, openArtifact, onClose, mode, onExpand, onChat, chatOpen, editPending }: ViewProps) {
  const [retry, setRetry] = useState(0);
  const { artifact, error } = useArtifact(reference, actions, retry);
  const renderer = artifactKinds[reference.kind];
  const View = renderer?.View;
  const text = typeof artifact?.data.preview === "string" ? artifact.data.preview : "";
  const [editError, setEditError] = useState("");
  const save: ArtifactViewProps["edit"] = async (patch, options) => {
    setEditError("");
    const result = await actions.editArtifact(artifact ?? reference, patch, options);
    if (result.error) setEditError(result.error);
    return result;
  };
  return (
    <section className="artifact-view" aria-label={reference.title}>
      <header className="artifact-view-bar">
        {mode === "sheet" && (
          <button type="button" className="btn-icon" aria-label="Close artifact" onClick={onClose}>
            <Icon d={close} size={20} />
          </button>
        )}
        <div className="artifact-view-title">
          <h2 title={reference.title}>{reference.title}</h2>
          <div className="artifact-summary">
            {renderer?.label ?? "Artifact"}
            {reference.summary && ` · ${reference.summary}`}
          </div>
        </div>
        {mode === "canvas" && (
          <button type="button" className="btn btn-small" aria-expanded={!!chatOpen} onClick={onChat}>
            Chat
          </button>
        )}
        {mode !== "sheet" && (
          <button
            type="button"
            className="btn-icon"
            aria-label={mode === "canvas" ? "Collapse canvas" : "Expand to canvas"}
            title={mode === "canvas" ? "Collapse canvas" : "Expand to canvas"}
            onClick={onExpand}
          >
            <Icon d={mode === "canvas" ? collapse : expand} />
          </button>
        )}
      </header>
      {editError && (
        <div className="error-line pad" role="alert">
          {editError}
        </div>
      )}
      <div className="artifact-body">
        {error ? (
          <div className="artifact-state">
            <p className="bad" role="alert">
              {error}
            </p>
            <button type="button" className="btn btn-small" onClick={() => setRetry((value) => value + 1)}>
              Retry
            </button>
          </div>
        ) : !artifact ? (
          <p className="artifact-state muted" role="status">
            Loading artifact…
          </p>
        ) : View ? (
          <View
            artifact={artifact}
            previous={previous}
            activity={activity}
            actions={actions}
            edit={save}
            editPending={!!editPending}
            openArtifact={openArtifact}
          />
        ) : text ? (
          <p className="artifact-preview-text">{text}</p>
        ) : (
          <p className="artifact-state muted">No preview available.</p>
        )}
      </div>
    </section>
  );
}

export function ArtifactSheet(props: Omit<ViewProps, "mode">) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const sheet = dialog.current;
    sheet?.showModal();
    return () => {
      sheet?.close();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className="artifact-sheet"
      aria-label={props.reference.title}
      onCancel={(event) => {
        event.preventDefault();
        props.onClose();
      }}
    >
      <ArtifactView {...props} mode="sheet" />
    </dialog>
  );
}
