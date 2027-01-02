import { type CSSProperties, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { FileView, fileLabel } from "@/entities/file";
import { sessionSubagents } from "@/entities/session";
import { type Actions, homeOn, type State } from "@/entities/yard";
import { ArtifactView, artifactKinds } from "@/features/artifact";
import { BrowserPane } from "@/features/browser";
import { ComputerView } from "@/features/computer";
import { ProcPane } from "@/features/processes";
import { TerminalPane } from "@/features/terminal";
import { SubagentRow } from "@/features/tool-activity";
import { TunnelsPane } from "@/features/tunnels";
import { type ArtifactRef, hostOf, type Item, type Previews, type SessionMeta } from "@/shared/api";
import { tunnelsOf, useWidth } from "@/shared/lib";
import { BROWSER, CLOSE, FILE, Icon, PROCESSES, REFRESH, Resizer, SCREEN, SUBAGENTS, TERMINAL, TUNNEL } from "@/shared/ui";

const PANE_W = 420;
const ROOMY_PANE_W = 780;

const TOOL_TABS = [
  { id: "terminal", label: "Terminal", icon: TERMINAL },
  { id: "agents", label: "Subagents", icon: SUBAGENTS },
  { id: "procs", label: "Processes", icon: PROCESSES },
] as const;

type Tab = (typeof TOOL_TABS)[number]["id"] | "tunnels" | "file" | "computer" | "browser" | "artifact";

export function WorkPane({
  shown,
  connected,
  actions,
  meta,
  state,
  items,
  browser,
  closeButton,
  onClose,
  computerNonce,
  onCloseComputer,
  previews,
  file,
  onOpenFile,
  onCloseFile,
  artifact,
  artifactPrevious,
  boardActivity,
  artifactNonce,
  artifactOnly,
  artifactEditPending,
  onCloseArtifact,
  onOpenArtifact,
  expanded,
  chatOpen,
  onExpand,
  onChat,
}: {
  shown: boolean;
  connected: boolean;
  actions: Actions;
  meta: SessionMeta;
  state: State;
  items: Item[];
  browser: boolean;
  closeButton: RefObject<HTMLButtonElement | null>;
  onClose(): void;
  computerNonce: number;
  onCloseComputer(): void;
  previews: Previews | null;
  file: { path: string; nonce: number } | null;
  onOpenFile(path: string): Promise<string | null>;
  onCloseFile(): void;
  artifact?: ArtifactRef;
  artifactPrevious?: ArtifactRef[];
  boardActivity?: string;
  artifactNonce?: number;
  artifactOnly: boolean;
  artifactEditPending: boolean;
  onCloseArtifact(): void;
  onOpenArtifact(id: string): void;
  expanded: boolean;
  chatOpen: boolean;
  onExpand(): void;
  onChat(): void;
}) {
  const [paneW, setPaneW] = useWidth("yard.paneWidth", PANE_W);
  const [artifactW, setArtifactW] = useWidth("yard.artifactPaneWidth", ROOMY_PANE_W);
  const [settled, setSettled] = useState(false);
  useEffect(() => setSettled(true), []);
  const firstTab: Tab = artifactOnly ? "tunnels" : "terminal";
  const [tab, setTab] = useState<Tab>(artifact ? "artifact" : firstTab);
  const maxWidth = Math.max(300, window.innerWidth - 640);
  const roomy = tab === "artifact" || tab === "computer" || tab === "browser";
  const width = Math.min(roomy ? artifactW : paneW, maxWidth);
  const artifactButton = useRef<HTMLButtonElement>(null);
  const artifactId = artifact?.id;
  useEffect(() => {
    if (artifactId) {
      setTab("artifact");
      requestAnimationFrame(() => artifactButton.current?.focus({ preventScroll: true }));
    } else {
      setTab((value) => (value === "artifact" ? (file ? "file" : artifactOnly && computerNonce ? "computer" : firstTab) : value));
    }
  }, [artifactId, artifactNonce]);
  const chooseTab = (value: Tab) => {
    if (expanded && value !== "artifact") onExpand();
    setTab(value);
  };
  useEffect(() => {
    if (file) setTab("file");
    else setTab((t) => (t === "file" ? firstTab : t));
  }, [file?.path, file?.nonce]);
  useEffect(() => {
    if (computerNonce) setTab("computer");
    else setTab((t) => (t === "computer" ? (artifactId ? "artifact" : firstTab) : t));
  }, [computerNonce]);
  useEffect(() => {
    if (artifactOnly) setTab((t) => (t === "artifact" || t === "computer" ? t : firstTab));
  }, [artifactOnly]);
  const [terminalUsed, setTerminalUsed] = useState(shown && !artifactOnly && !artifact);
  const [browserUsed, setBrowserUsed] = useState(false);
  const browserOffered = browser && !artifactOnly;
  useEffect(() => {
    if (tab === "browser" && !browserOffered) setTab(firstTab);
  }, [tab, browserOffered]);
  const agents = useMemo(() => (tab === "agents" ? sessionSubagents(items) : []), [tab, items]);
  useEffect(() => {
    if (shown && tab === "terminal" && !artifactOnly) setTerminalUsed(true);
  }, [shown, tab, artifactOnly]);
  return (
    <section
      id="session-workspace"
      className={`pane ${settled ? "settled" : ""}`}
      aria-label="Workspace"
      hidden={!shown}
      style={{ "--pane-w": `${width}px` } as CSSProperties}
    >
      <Resizer
        width={width}
        min={300}
        max={maxWidth}
        initial={roomy ? ROOMY_PANE_W : PANE_W}
        dir={-1}
        cssVar="--pane-w"
        label="Resize the workspace pane"
        onWidth={roomy ? setArtifactW : setPaneW}
      />
      <header className={`bar tabs workspace-tabs ${previews ? "with-tunnels" : ""}`}>
        <button type="button" ref={closeButton} className="btn-icon workspace-close" aria-label="Back to conversation" onClick={onClose}>
          <Icon d={CLOSE} />
        </button>
        {!artifactOnly &&
          TOOL_TABS.map(({ id, label, icon }) => (
            <button
              type="button"
              key={id}
              className={`tab ${tab === id ? "active" : ""}`}
              aria-pressed={tab === id}
              aria-label={label}
              title={label}
              onClick={() => chooseTab(id)}
            >
              <Icon d={icon} size={14} />
              <span className="tab-label">{label}</span>
            </button>
          ))}
        {browserOffered && (
          <button
            type="button"
            className={`tab ${tab === "browser" ? "active" : ""}`}
            aria-pressed={tab === "browser"}
            aria-label="Browser"
            title="Browser"
            onClick={() => {
              setBrowserUsed(true);
              chooseTab("browser");
            }}
          >
            <Icon d={BROWSER} size={14} />
            <span className="tab-label">Browser</span>
          </button>
        )}
        {previews && (
          <button
            type="button"
            className={`tab ${tab === "tunnels" ? "active" : ""}`}
            aria-pressed={tab === "tunnels"}
            aria-label="Tunnels"
            title="Tunnels"
            onClick={() => chooseTab("tunnels")}
          >
            <Icon d={TUNNEL} size={14} />
            <span className="tab-label">Tunnels</span>
            {tunnelsOf(previews).some((t) => t.open) && <span className="dot dot-running" role="img" aria-label="Open" />}
          </button>
        )}
        {!artifactOnly && file && (
          <span className={`file-tab ${tab === "file" ? "active" : ""}`}>
            <button
              type="button"
              className={`tab ${tab === "file" ? "active" : ""}`}
              aria-pressed={tab === "file"}
              aria-label={fileLabel(file.path)}
              title={file.path}
              onClick={() => chooseTab("file")}
            >
              <Icon d={FILE} size={13} />
              <span className="file-tab-name">{fileLabel(file.path)}</span>
            </button>
            <button type="button" className="btn-icon file-tab-close" aria-label={`Close ${fileLabel(file.path)}`} onClick={onCloseFile}>
              <Icon d={CLOSE} size={12} />
            </button>
          </span>
        )}
        {computerNonce > 0 && (
          <span className={`file-tab ${tab === "computer" ? "active" : ""}`}>
            <button
              type="button"
              className={`tab ${tab === "computer" ? "active" : ""}`}
              aria-pressed={tab === "computer"}
              aria-label="Computer"
              title="Computer"
              onClick={() => chooseTab("computer")}
            >
              <Icon d={SCREEN} size={13} />
              <span className="file-tab-name">Computer</span>
            </button>
            <button type="button" className="btn-icon file-tab-close" aria-label="Close computer tab" onClick={onCloseComputer}>
              <Icon d={CLOSE} size={12} />
            </button>
          </span>
        )}
        {artifact && (
          <span className={`file-tab ${tab === "artifact" ? "active" : ""}`}>
            <button
              type="button"
              ref={artifactButton}
              className={`tab ${tab === "artifact" ? "active" : ""}`}
              aria-pressed={tab === "artifact"}
              title={artifact.title}
              onClick={() => chooseTab("artifact")}
            >
              <Icon d={artifactKinds[artifact.kind]?.icon ?? FILE} size={13} />
              <span className="file-tab-name">
                {artifact.title}
                {artifact.kind === "todo" && artifact.summary && ` · ${artifact.summary}`}
              </span>
            </button>
            <button type="button" className="btn-icon file-tab-close" aria-label="Close artifact tab" onClick={onCloseArtifact}>
              <Icon d={CLOSE} size={12} />
            </button>
          </span>
        )}
        <span className="spacer" />
        {tab === "procs" && (
          <button type="button" className="btn-icon" aria-label="Refresh processes" onClick={() => actions.loadProcs(meta.id)}>
            <Icon d={REFRESH} />
          </button>
        )}
      </header>
      {terminalUsed && <TerminalPane sessionId={meta.id} connected={connected} visible={shown && tab === "terminal"} actions={actions} />}
      {browserUsed && browserOffered && (
        <BrowserPane
          key={meta.id}
          sessionId={meta.id}
          host={hostOf(meta)}
          visible={shown && tab === "browser"}
          state={state}
          actions={actions}
          screen={<ComputerView state={state} host={hostOf(meta)} />}
        />
      )}
      {shown && tab === "agents" && (
        <section aria-label="Session subagents" className="pane-body subagents-pane">
          {agents.length ? (
            <>
              <div className="workspace-summary">
                <strong>
                  {agents.length} {agents.length === 1 ? "subagent" : "subagents"}
                </strong>
                <span>{agents.filter((agent) => agent.state === "running").length} running</span>
              </div>
              {agents.map((agent) => (
                <SubagentRow key={agent.key} entry={agent} card />
              ))}
            </>
          ) : (
            <div className="workspace-empty">
              <Icon d={SUBAGENTS} size={20} />
              <p>No subagents in this session.</p>
            </div>
          )}
        </section>
      )}
      {shown && tab === "procs" && <ProcPane meta={meta} state={state} actions={actions} visible />}
      {shown && tab === "tunnels" && previews && <TunnelsPane sessionId={meta.id} previews={previews} state={state} actions={actions} />}
      {file && tab === "file" && (
        <FileView sessionId={meta.id} path={file.path} nonce={file.nonce} home={homeOn(state, hostOf(meta))} actions={actions} onOpen={onOpenFile} />
      )}
      {shown && computerNonce > 0 && tab === "computer" && <ComputerView state={state} host={hostOf(meta)} />}
      {shown && artifact && tab === "artifact" && (
        <ArtifactView
          key={artifact.id}
          reference={artifact}
          previous={artifactPrevious}
          activity={boardActivity}
          editPending={artifactEditPending}
          actions={actions}
          openArtifact={onOpenArtifact}
          onClose={onCloseArtifact}
          mode={expanded ? "canvas" : "workspace"}
          onExpand={onExpand}
          onChat={onChat}
          chatOpen={chatOpen}
        />
      )}
    </section>
  );
}
