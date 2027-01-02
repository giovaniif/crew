import { type CSSProperties, Fragment, type ReactNode, type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AgentAvatar,
  activePlaces,
  agentHost,
  agentOf,
  isEarlierConversation,
  leadingMention,
  matePaint,
  openTasks,
  TASK_LABEL,
  taskState,
  taskTitle,
} from "@/entities/agent";
import { appendToComposer } from "@/entities/draft";
import {
  accountLabel,
  accountName,
  accountOf,
  canSteer,
  ENGINE_NAME,
  EngineIcon,
  modelName,
  queuedHint,
  STANDARD_SPEED,
  setupSettings,
  shownEffort,
} from "@/entities/engine";
import { fileLabel, MarkdownSession, SessionImages, sessionImages } from "@/entities/file";
import { FileLinks, PreviewUrl } from "@/entities/message";
import { dragHasSession, handoffLinks, layout, SESSION_DRAG_TYPE, stillPinned } from "@/entities/session";
import { answersGuest, joinedMessage, mateOfDm, moveTargets, sessionPlace, slackPlaceRoute } from "@/entities/slack";
import { type Cue, currentLanguage, phrasesFor, voiceCue, voiceSaying } from "@/entities/voice";
import { type Actions, accountsOn, homeOn, hostName, hostOnline, modelsOn, type State, type UploadTarget } from "@/entities/yard";
import { ArtifactCard, ArtifactSheet, TodoProgress } from "@/features/artifact";
import { Composer } from "@/features/composer";
import { computerFor } from "@/features/computer";
import { ConnectCard } from "@/features/connect-service";
import { DesignBriefDialog, DesignCard, DesignLive, HandbackCard } from "@/features/design";
import { useAgentMove, useAgentSave } from "@/features/edit-agent";
import { EngineNotice, LoginDialog } from "@/features/engine-login";
import { StallNote } from "@/features/host-status";
import { needsPhoneSetup } from "@/features/mobile-setup";
import { canLinkSession } from "@/features/session-links";
import { AgentRunPickers, agentSettings, PermissionPicker, RunPicker } from "@/features/session-setup";
import { type ActivityActor, ActivityRow, LiveActivity } from "@/features/tool-activity";
import { type Agent, type Attachment, hostOf, type Item, type MessageOrigin, type SessionMeta, type TaskMark } from "@/shared/api";
import { WORKSPACE_NARROW } from "@/shared/config";
import { hourOf, saveFile, tilde, tunnelsOf, useEscape, useMedia, usePanelCollapsed } from "@/shared/lib";
import { Cloud, HeaderMenu, HeaderMenuItem, Icon, MenuButton, PHONE, RIGHT_PANEL, SCREEN, STOP } from "@/shared/ui";
import { leavesWorkspace } from "../lib/leavesWorkspace";
import { useSlackNames } from "../model/useSlackNames";
import { AgentBar } from "./AgentBar";
import { AgentRequests } from "./AgentRequests";
import { DeleteItems } from "./DeleteItems";
import { ItemView } from "./ItemView";
import { JoinedLine } from "./JoinedLine";
import { PendingList } from "./PendingList";
import { QuoteReply } from "./QuoteReply";
import { openPullRequest, SessionPullRequest } from "./SessionPullRequest";
import { TaskAsks } from "./TaskAsks";
import { TaskList } from "./TaskList";
import { ReplyingTo } from "./TaskResult";
import { WidgetFrame } from "./WidgetFrame";
import { WorkPane } from "./WorkPane";

export function SessionView({
  meta,
  state,
  actions,
  before,
  embedded,
  draggedSession,
}: {
  meta: SessionMeta;
  state: State;
  actions: Actions;
  before?: ReactNode;
  embedded?: boolean;
  draggedSession?: RefObject<string | null>;
}) {
  const [linkDrop, setLinkDrop] = useState(false);
  useEffect(() => {
    if (!draggedSession) return;
    const clear = () => setLinkDrop(false);
    window.addEventListener("dragend", clear);
    return () => window.removeEventListener("dragend", clear);
  }, [draggedSession]);
  const [workspace, setWorkspace] = useState(false);
  const [workspaceCollapsed, setWorkspaceCollapsed] = usePanelCollapsed("yard.workspaceCollapsed");
  const wide = !useMedia(WORKSPACE_NARROW);
  const workspaceShown = wide ? !workspaceCollapsed : workspace;
  const workspaceLabel = workspaceCollapsed ? "Expand workspace" : "Collapse workspace";
  const workspaceOpenButton = useRef<HTMLButtonElement>(null);
  const workspaceCloseButton = useRef<HTMLButtonElement>(null);
  const openWorkspace = () => {
    setWorkspace(true);
    requestAnimationFrame(() => workspaceCloseButton.current?.focus({ preventScroll: true }));
  };
  const closeWorkspace = () => {
    setWorkspace(false);
    requestAnimationFrame(() => workspaceOpenButton.current?.focus({ preventScroll: true }));
  };
  useEffect(() => setWorkspace(false), [wide]);
  useEscape(!wide && workspace, (e) => leavesWorkspace(e) && closeWorkspace());
  const thread = state.threads[meta.id];
  const items = thread?.items ?? [];
  const imageSession = useMemo(
    () => ({ id: meta.id, engine: ENGINE_NAME[meta.engine], actions, images: sessionImages(items) }),
    [meta.id, meta.engine, actions, items],
  );
  const slackNames = useSlackNames(items, meta.agent ?? undefined, actions);
  const changes = state.changes[meta.id];
  const busy = meta.status === "running" || meta.status === "needs_approval";
  const host = hostOf(meta);
  const online = hostOnline(state, host);
  const models = modelsOn(state, host);

  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const lastTop = useRef(0);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [items]);
  useEffect(() => {
    const el = scroller.current;
    const column = el?.firstElementChild;
    if (!el || !column) return;
    const keep = () => {
      if (pinned.current) el.scrollTop = el.scrollHeight;
    };
    const watch = new ResizeObserver(keep);
    watch.observe(column);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const last = useRef(meta.status);
  useEffect(() => {
    if (last.current !== "idle" && meta.status === "idle") actions.loadChanges(meta.id);
    last.current = meta.status;
  }, [meta.status]);
  const said = useMemo(() => voiceCue(items, phrasesFor(currentLanguage())), [items]);
  const saying = useMemo(() => voiceSaying(items, phrasesFor(currentLanguage())), [items]);
  const saidKey = useRef(said?.key);
  const [cue, setCue] = useState<{ n: number; turn: string; cue: Cue } | null>(null);
  useEffect(() => {
    if (said?.key === saidKey.current) return;
    saidKey.current = said?.key;
    if (said) setCue((c) => ({ n: (c?.n ?? 0) + 1, turn: said.turn, cue: said.cue }));
  }, [said?.key]);
  const approval = meta.status === "needs_approval";
  const voice = useMemo(() => ({ scope: meta.id, cue, saying, approval }), [meta.id, cue, saying, approval]);

  const running = meta.status === "running" || meta.status === "needs_approval";
  const handoffs = useMemo(() => handoffLinks(items, meta, state.sessions), [items, meta, state.sessions]);
  const lastItem = items[items.length - 1];
  const working = meta.status === "running" && !(lastItem?.kind === "assistant" && lastItem.streaming);
  const turnStart = useMemo(() => {
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (it.kind === "turn") return it.end == null ? (it.start ?? null) : null;
    }
    return null;
  }, [items]);
  const uploadTarget = useMemo<UploadTarget>(() => ({ sessionId: meta.id }), [meta.id]);
  const [loggingIn, setLoggingIn] = useState(false);
  const accounts = accountsOn(state, host);
  const sessionAccount = accountLabel(accounts, meta);
  const place = sessionPlace(state.slack?.places, meta);
  const slackRoute = place && slackPlaceRoute(place, state.slackInbox);
  const agent = agentOf(state.agents, meta) ?? state.agents.find((a) => a.id === place?.agentId);
  const actor = useMemo<ActivityActor>(() => (agent ? { kind: "agent", agent } : { kind: "engine", engine: meta.engine }), [agent, meta.engine]);
  const mate = !!agent;
  const rows = useMemo(() => layout(items, running, mate), [items, running, mate]);
  const hasLiveWork = working && rows.some((r) => (r.type === "work" && r.live) || (r.type === "activity" && !!r.live));
  const paint = agent && matePaint(agent.color);
  const sharedDm = agent?.chat === meta.id && state.slack?.agentApps?.[agent.id]?.ownerDmSync;
  const mateDm = sharedDm ? state.slackInbox.find((c) => mateOfDm(c, [agent], state.slack?.agentApps) === agent.id) : undefined;
  useEffect(() => {
    if (mateDm && mateDm.unread > 0 && mateDm.lastTs > mateDm.lastRead) actions.slackRead(mateDm.team, mateDm.id, mateDm.lastTs);
  }, [mateDm?.team, mateDm?.id, mateDm?.lastTs, mateDm?.unread]);
  const earlier = !!agent && (isEarlierConversation(agent, meta.id) || (!!place && host !== agentHost(agent)));
  const isChat = !!agent && agent.chat === meta.id;
  const tasks = useMemo(() => (agent && isChat ? openTasks(agent, state.sessions) : []), [agent, isChat, state.sessions]);
  const doing = agent && meta.task ? taskState(meta) : null;
  const [replyTo, setReplyTo] = useState<{ task: TaskMark; error?: string } | null>(null);
  const reply = (task: TaskMark) => {
    setReplyTo({ task });
    appendToComposer(meta.id, "");
  };
  const mentionable = host === "local" || !!agent;
  const agentEdit = useAgentSave(actions, earlier ? undefined : agent?.id);
  const agentMove = useAgentMove(state, earlier ? undefined : agent, agentEdit.save);
  const noPane = !!agent && !agent.cwd;
  const [artifactTab, setArtifactTab] = useState<{ id: string; nonce: number } | null>(null);
  const [canvas, setCanvas] = useState(false);
  const [canvasChat, setCanvasChat] = useState(false);
  const artifactOpener = useRef<HTMLButtonElement>(null);
  const selectedArtifact = items.find((item) => item.kind === "artifact" && item.artifact.id === artifactTab?.id);
  const artifact = selectedArtifact?.kind === "artifact" ? selectedArtifact.artifact : undefined;
  const editPending = selectedArtifact?.kind === "artifact" && selectedArtifact.pendingEdit != null;
  const plan = busy ? items.find((item) => item.kind === "artifact" && item.artifact.kind === "todo") : undefined;
  const artifactPrevious = selectedArtifact?.kind === "artifact" ? selectedArtifact.previous : undefined;
  const boardActivity =
    artifact?.kind === "board" &&
    running &&
    items
      .slice(items.findLastIndex((item) => item.kind === "turn"))
      .some((item) => item.kind === "tool" && item.state === "running" && item.toolKind === "board")
      ? `${ENGINE_NAME[meta.engine]} is updating a board`
      : undefined;
  const expanded = wide && canvas && !!artifact;
  const collapseCanvas = () => {
    setCanvas(false);
    setCanvasChat(false);
  };
  const closeArtifact = () => {
    setArtifactTab(null);
    collapseCanvas();
    requestAnimationFrame(() => artifactOpener.current?.focus({ preventScroll: true }));
  };
  const openArtifact = (id: string, opener?: HTMLButtonElement) => {
    if (opener) artifactOpener.current = opener;
    setArtifactTab((tab) => ({ id, nonce: (tab?.nonce ?? 0) + 1 }));
    if (wide) setWorkspaceCollapsed(false);
  };
  const computer = computerFor(meta, state, agent);
  const [computerNonce, setComputerNonce] = useState(0);
  const computerOpen = computer && computerNonce > 0;
  const openComputer = () => {
    collapseCanvas();
    setComputerNonce((n) => n + 1);
    if (wide) setWorkspaceCollapsed(false);
    else openWorkspace();
  };
  const closeComputer = () => {
    setComputerNonce(0);
    if (noPane && !wide) closeWorkspace();
  };
  const hostPreviews = host === "local" ? state.previews : null;
  const ownTunnels = tunnelsOf(hostPreviews).some((tunnel) => tunnel.sessions.includes(meta.id));
  const previews = noPane && !ownTunnels ? null : hostPreviews;
  const tunnelsOnly = noPane && ownTunnels;
  const hadTunnels = useRef(tunnelsOnly);
  useEffect(() => {
    if (hadTunnels.current && !tunnelsOnly && noPane && !wide && !computerOpen) closeWorkspace();
    hadTunnels.current = tunnelsOnly;
  }, [tunnelsOnly]);
  const phoneSetup = needsPhoneSetup(state.mobile, state.hostMobile);
  const pullRequest = openPullRequest(state.pr[meta.id]);
  const branch = meta.branch || changes?.branch || tilde(meta.cwd, homeOn(state, host));
  const offersComputer = computer && !(computerOpen && workspaceShown);
  const computerButton = offersComputer && (
    <button type="button" className="btn-icon computer-open" aria-label="Computer" title="Watch or use the agents' computer" onClick={openComputer}>
      <Icon d={SCREEN} size={16} />
    </button>
  );
  const computerItem = (close: () => void) =>
    offersComputer && (
      <HeaderMenuItem
        className="menu-narrow"
        icon={SCREEN}
        onClick={() => {
          close();
          openComputer();
        }}
      >
        Computer
      </HeaderMenuItem>
    );
  const stopButton = busy && online && (
    <button type="button" className="btn stop-turn" onClick={() => actions.interrupt(meta.id)}>
      <Icon d={STOP} size={14} />
      Stop
    </button>
  );
  const workspaceToggle = wide ? (
    <button
      type="button"
      className="btn-icon workspace-toggle-desktop"
      aria-label={workspaceLabel}
      title={workspaceLabel}
      aria-controls="session-workspace"
      aria-expanded={workspaceShown}
      onClick={() => {
        collapseCanvas();
        setWorkspaceCollapsed(!workspaceCollapsed);
      }}
    >
      <Icon d={RIGHT_PANEL} size={18} />
    </button>
  ) : (
    <button
      type="button"
      className="btn-icon workspace-toggle"
      ref={workspaceOpenButton}
      aria-label="Workspace"
      title="Workspace"
      aria-controls="session-workspace"
      aria-expanded={workspaceShown}
      onClick={openWorkspace}
    >
      <Icon d={RIGHT_PANEL} size={18} />
    </button>
  );
  const designOpened = useRef<string | null>(null);
  const hasDesign = meta.kind === "design" && items.some((item) => item.kind === "artifact" && item.artifact.id === "design");
  useEffect(() => {
    if (!hasDesign || !wide || designOpened.current === meta.id) return;
    designOpened.current = meta.id;
    openArtifact("design");
  }, [hasDesign, wide, meta.id]);
  const [openedFile, setOpenedFile] = useState<{ path: string; nonce: number } | null>(null);
  const [designing, setDesigning] = useState(false);
  useEffect(() => setOpenedFile(null), [meta.id]);
  const openFile = async (path: string): Promise<string | null> => {
    if (noPane) {
      const read = await actions.readFile(meta.id, path);
      if ("error" in read) return read.error;
      saveFile(read.name, read.data);
      return null;
    }
    if (/\.(?:mmd|mermaid)$/i.test(fileLabel(path))) {
      const result = await actions.openMermaid(meta.id, path);
      if (result.id) {
        openArtifact(result.id);
        return null;
      }
      return result.error ?? "The diagram could not be opened.";
    }
    if (/\.(?:md|markdown)$/i.test(fileLabel(path))) {
      const id = await actions.openMarkdown(meta.id, path);
      if (id) {
        openArtifact(id);
        return null;
      }
    }
    setOpenedFile((f) => ({ path, nonce: (f?.nonce ?? 0) + 1 }));
    collapseCanvas();
    if (wide) setWorkspaceCollapsed(false);
    else openWorkspace();
    return null;
  };
  const submit = async (text: string, attachments: Attachment[]) => {
    if (/^\/login\s*$/.test(text.trim()) && !attachments.length) {
      setLoggingIn(true);
      return;
    }
    if (/^\/connect\s*$/.test(text.trim()) && !attachments.length) {
      actions.go({ page: "connectors" });
      return;
    }
    const routed = mentionable ? leadingMention(text, state.agents) : null;
    if (routed && routed.agent.id !== agent?.id) {
      if (!routed.rest && !attachments.length) return false;
      const r = await actions.askAgent(
        routed.agent.id,
        routed.rest,
        attachments.map((a) => a.id),
      );
      return r.error ? false : undefined;
    }
    pinned.current = true;
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
    if (replyTo) {
      const r = await actions.replyTask(
        replyTo.task.id,
        text,
        attachments.map((a) => a.id),
      );
      setReplyTo(r.error ? { ...replyTo, error: r.error } : null);
      return r.error ? false : undefined;
    }
    actions.send(
      meta.id,
      text,
      attachments.map((a) => a.id),
    );
  };
  const toAgent = (other: Agent) => (other.id === agent?.id ? null : `Goes to ${other.name}, not this ${agent ? "conversation" : "session"}`);
  const answerKeys = useMemo(() => {
    const keys = new Set<string>();
    let waiting = false;
    for (const it of items) {
      if (it.kind === "user" && !it.steered) waiting = true;
      else if (it.kind === "assistant" && it.task) keys.add(it.key);
      else if (it.kind === "assistant" && waiting) {
        keys.add(it.key);
        waiting = false;
      }
    }
    return keys;
  }, [items, agent?.id]);
  const lastAnswerKey = useMemo(() => items.findLast((it) => it.kind === "assistant" && !it.task && answerKeys.has(it.key))?.key, [items, answerKeys]);
  const loadAttachment = (a: Attachment) => actions.attachmentUrl(meta.id, a);
  const [starting, setStarting] = useState(false);
  useEffect(() => setStarting(false), [meta.status, state.errorCount, state.connected]);
  const joinedLine = (mate: Agent, origin: MessageOrigin | undefined) => {
    const joined = joinedMessage(origin, meta);
    if (!joined) return undefined;
    return (
      <JoinedLine
        why={joined.why}
        targets={moveTargets(activePlaces(state, mate), state.sessions, meta.id, joined.key)}
        disabled={!online}
        onMove={(to) => actions.moveSlackMessage(mate.id, meta.id, joined.key, to)}
      />
    );
  };
  const renderItem = (item: Item) => (
    <Fragment key={item.key}>
      {answerKeys.has(item.key) && (agent || (item.kind === "assistant" && item.at != null)) && (
        <div className="agent-says">
          {agent && <AgentAvatar agent={agent} size="sm" busy={busy && item.key === lastAnswerKey} />}
          {agent && <strong>{agent.name}</strong>}
          {item.kind === "assistant" && item.at != null && <span className="msg-time">{hourOf(item.at)}</span>}
        </div>
      )}
      {item.kind === "connector" ? (
        <ConnectCard item={item} meta={meta} state={state} actions={actions} />
      ) : item.kind === "design" ? (
        <DesignCard item={item} meta={meta} state={state} actions={actions} />
      ) : item.kind === "design_handback" ? (
        <HandbackCard h={item.handback} meta={meta} actions={actions} />
      ) : item.kind === "note" && item.session && state.sessions[item.session]?.kind === "design" && state.sessions[item.session]?.parent === meta.id ? (
        <>
          <div className="note design-started">
            <EngineIcon engine="claude" size={13} /> You started a Claude design sub-session.
          </div>
          <DesignLive child={state.sessions[item.session]!} state={state} actions={actions} />
        </>
      ) : item.kind === "user" && (item.origin?.kind === "connector" || item.origin?.kind === "design") ? null : (
        <ItemView
          item={item}
          link={handoffs[item.key]}
          joined={agent && (item.kind === "user" || item.kind === "note") ? joinedLine(agent, item.origin) : undefined}
          onOpen={(id) => actions.go({ page: "session", id })}
          queued={meta.status === "queued"}
          starting={starting}
          loadAttachment={loadAttachment}
          onStart={() => {
            if (starting) return;
            setStarting(true);
            actions.startNow(meta.id);
          }}
          onDecide={(id, d, answers) => actions.approve(meta.id, id, d, answers)}
          asker={ENGINE_NAME[meta.engine]}
          agents={state.agents}
          names={slackNames}
          mate={mate}
          hasTask={(id) => !!state.sessions[id]}
          onReply={online && isChat && !earlier ? reply : undefined}
        />
      )}
    </Fragment>
  );

  return (
    <PreviewUrl.Provider value={hostPreviews?.url ?? null}>
      <FileLinks.Provider value={openFile}>
        <SessionImages.Provider value={imageSession}>
          <MarkdownSession.Provider value={{ id: meta.id, engine: ENGINE_NAME[meta.engine], actions, items, busy }}>
            <div
              className={`session ${!wide && workspace ? "workspace-open" : ""}${expanded ? " session-canvas" : ""}${canvasChat ? " canvas-chat-open" : ""}`}
            >
              {!wide && workspace && <div className="workspace-scrim" aria-hidden="true" onClick={closeWorkspace} />}
              <main
                className={`thread${linkDrop ? " session-link-drop" : ""}`}
                inert={(expanded && !canvasChat) || (!wide && workspace)}
                onDragOver={(event) => {
                  const id = draggedSession?.current;
                  const child = id ? state.sessions[id] : undefined;
                  if (!online || !child || !dragHasSession(event.dataTransfer) || !canLinkSession(child, meta, state.sessions)) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  setLinkDrop(true);
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setLinkDrop(false);
                }}
                onDrop={(event) => {
                  setLinkDrop(false);
                  const id = event.dataTransfer.getData(SESSION_DRAG_TYPE);
                  const child = state.sessions[id];
                  if (!online || !child || id !== draggedSession?.current || !canLinkSession(child, meta, state.sessions)) return;
                  event.preventDefault();
                  actions.linkSession(child.id, meta.id);
                }}
              >
                {agent ? (
                  <AgentBar
                    state={state}
                    agent={agent}
                    actions={actions}
                    host={host}
                    busy={busy && !earlier}
                    menu={computerItem}
                    end={(!noPane || tunnelsOnly) && workspaceToggle}
                  >
                    {!meta.slackAccess && stopButton}
                    {computerButton}
                  </AgentBar>
                ) : (
                  <header className="bar session-bar">
                    <MenuButton />
                    <div className="bar-title">
                      <h1 title={meta.title}>{meta.title}</h1>
                      <div className="bar-meta">
                        <code title={branch}>{branch}</code>
                        <SessionPullRequest sessionId={meta.id} online={online} busy={busy} pr={state.pr[meta.id]} load={actions.loadPr} />
                        {sessionAccount && (
                          <span className="session-account" title="The account this session runs under. It can't be changed mid-session.">
                            {sessionAccount}
                          </span>
                        )}
                        {host !== "local" && (
                          <span className="bar-host">
                            <Cloud size={13} />
                            {hostName(state, host)}
                            {!online && " · offline"}
                          </span>
                        )}
                      </div>
                    </div>
                    {stopButton}
                    {pullRequest && (
                      <button
                        type="button"
                        className="btn session-review"
                        onClick={() => actions.go({ page: "review", id: meta.id })}
                        aria-label={`Review pull request #${pullRequest.number}`}
                      >
                        Review
                      </button>
                    )}
                    {computerButton}
                    {(online || phoneSetup) && (
                      <HeaderMenu key={meta.id} label="Session actions">
                        {(close) => (
                          <>
                            {computerItem(close)}
                            {phoneSetup && (
                              <HeaderMenuItem
                                icon={PHONE}
                                onClick={() => {
                                  close();
                                  actions.go({ page: "settings", section: "phone" });
                                }}
                              >
                                Set up iPhone app
                              </HeaderMenuItem>
                            )}
                            {online && (
                              <DeleteItems
                                title={meta.title}
                                worktree={!!(meta.branch && meta.repo)}
                                onConfirm={(removeWorktree) => {
                                  close();
                                  actions.remove(meta.id, removeWorktree);
                                }}
                              />
                            )}
                          </>
                        )}
                      </HeaderMenu>
                    )}
                    {workspaceToggle}
                    {linkDrop && (
                      <div className="session-link-drop-note" role="status">
                        Drop to link to this session
                      </div>
                    )}
                  </header>
                )}
                <div
                  className="scroll"
                  ref={scroller}
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    pinned.current = stillPinned(pinned.current, lastTop.current, el.scrollTop, el.scrollHeight - el.scrollTop - el.clientHeight);
                    lastTop.current = el.scrollTop;
                  }}
                >
                  <div
                    className={mate ? "column mate-thread" : "column"}
                    style={paint ? ({ "--mate-bubble-fill": paint.fill, "--mate-bubble-ink": paint.ink } as CSSProperties) : undefined}
                  >
                    {(place || meta.task) && agent && !embedded && (
                      <div className="note agent-earlier">
                        {place?.name ?? taskTitle(meta)}
                        {doing && ` · ${TASK_LABEL[doing]}`}
                        {slackRoute && (
                          <button type="button" className="btn-text note-link" onClick={() => actions.go(slackRoute)}>
                            Open Slack conversation
                          </button>
                        )}
                        <button type="button" className="btn-text note-link" onClick={() => actions.go({ page: "agent", id: agent.id })}>
                          Back to {agent.name}
                        </button>
                      </div>
                    )}
                    {before}
                    {rows.map((row) =>
                      row.type === "artifacts" ? (
                        <div key={row.key} className="artifact-cards">
                          {row.entries.map((entry) => (
                            <ArtifactCard
                              key={entry.key}
                              reference={entry.artifact}
                              selected={entry.artifact.id === artifact?.id}
                              actions={actions}
                              onOpen={openArtifact}
                            />
                          ))}
                        </div>
                      ) : (
                        <ActivityRow
                          key={row.key}
                          row={row}
                          render={renderItem}
                          widget={(t) => t.app && <WidgetFrame sessionId={meta.id} app={t.app} actions={actions} />}
                          working={working}
                          since={turnStart}
                          actor={actor}
                        />
                      ),
                    )}
                    {isChat && <TaskAsks state={state} actions={actions} chat={meta} tasks={tasks} />}
                    {meta.claudeResumeAt && (
                      <div className="note" role="status">
                        Claude reached its five-hour limit. This session resumes at {hourOf(meta.claudeResumeAt)}.
                        {online && (
                          <button type="button" className="btn-text note-link" onClick={() => actions.interrupt(meta.id)}>
                            Cancel resume
                          </button>
                        )}
                      </div>
                    )}
                    {working && !hasLiveWork && <LiveActivity entries={[]} since={turnStart} actor={actor} showWaitingRows={!mate} />}
                    {meta.status === "running" && <StallNote state={state} actions={actions} sessionId={meta.id} host={host} />}
                    {!busy && !!meta.background?.length && (
                      <LiveActivity
                        entries={[]}
                        since={null}
                        actor={actor}
                        sublabel={meta.background.length === 1 ? "1 subagent still working…" : `${meta.background.length} subagents still working…`}
                      />
                    )}
                  </div>
                </div>
                {online && !earlier && <QuoteReply sessionId={meta.id} />}
                {earlier ? (
                  <div className="dock">
                    <div className="muted small offline-note agent-earlier-dock">
                      {agent!.name} moved to {hostName(state, agent!.host || "local")}; this conversation stays here to read.
                      <button type="button" className="btn-text note-link" onClick={() => actions.go({ page: "agent", id: agent!.id })}>
                        Open its conversation
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="dock">
                    {!online && (
                      <div className="muted small offline-note">
                        {agent
                          ? `${agent.name} runs on ${hostName(state, host)}, which is offline. Messages can't be sent until it is back.`
                          : `${hostName(state, host)} is offline. This session comes back when it reconnects.`}
                      </div>
                    )}
                    {online && <EngineNotice state={state} host={host} engine={meta.engine} account={accountOf(meta)} onLogin={() => setLoggingIn(true)} />}
                    {loggingIn && (
                      <LoginDialog
                        state={state}
                        actions={actions}
                        host={host}
                        engine={meta.engine}
                        account={accountOf(meta)}
                        onClose={() => setLoggingIn(false)}
                      />
                    )}
                    {online && (
                      <PendingList
                        pending={meta.pending ?? []}
                        busy={busy}
                        hint={queuedHint(meta.engine, !answersGuest(meta.answering))}
                        onSteer={
                          meta.status === "running" && canSteer(meta.engine) && !answersGuest(meta.answering)
                            ? (id) => actions.steerQueued(meta.id, id)
                            : undefined
                        }
                        onEdit={(id) => actions.unqueue(meta.id, id)}
                        onRemove={(id) => actions.unqueue(meta.id, id, true)}
                      />
                    )}
                    {isChat && (
                      <TaskList
                        tasks={tasks}
                        disabled={!online}
                        onOpen={(task) => actions.go({ page: "session", id: task.id })}
                        onStop={(task) => actions.interrupt(task.id)}
                      />
                    )}
                    {replyTo && <ReplyingTo task={replyTo.task} error={replyTo.error} onCancel={() => setReplyTo(null)} />}
                    {sharedDm && <p className="muted small offline-note">Text messages sync with your Slack DM.</p>}
                    {agent && !earlier && <AgentRequests state={state} actions={actions} agent={agent} />}
                    {agentMove.confirm}
                    {designing && <DesignBriefDialog session={meta} state={state} actions={actions} onClose={() => setDesigning(false)} />}
                    {agentEdit.error && (
                      <div className="small error-line agent-edit-error" role="alert">
                        {agentEdit.error}
                      </div>
                    )}
                    {plan?.kind === "artifact" && <TodoProgress reference={plan.artifact} actions={actions} onOpen={openArtifact} />}
                    <Composer
                      placeholder={
                        !online
                          ? "Offline"
                          : meta.status === "queued"
                            ? "Queued: Start anyway to reply"
                            : busy
                              ? "Queue a message for the mate"
                              : agent
                                ? `Reply to ${agent.name}`
                                : "Reply"
                      }
                      mentions={mentionable ? state.agents : undefined}
                      mentionHint={toAgent}
                      rows={1}
                      busy={meta.status === "queued" || !online}
                      queueing={busy ? (sharedDm ? "Sends when the next turn starts" : queuedHint(meta.engine, !answersGuest(meta.answering))) : undefined}
                      onEditLastQueued={() => {
                        const last = meta.pending?.[meta.pending.length - 1];
                        if (!last) return false;
                        actions.unqueue(meta.id, last.id);
                        return true;
                      }}
                      appendFor={meta.id}
                      target={uploadTarget}
                      skills={{ host, cwd: meta.cwd, load: actions.listSkills }}
                      upload={actions.upload}
                      transcribe={actions.transcribe}
                      voiceHost={actions.voiceHost}
                      onSubmit={submit}
                      voice={voice}
                      settings={
                        agent
                          ? agentSettings(state, agent)
                          : setupSettings(
                              modelName(models, meta.engine, meta.model),
                              accountName(accounts, meta.engine, accountOf(meta)),
                              shownEffort(models, meta.engine, meta.model, meta.effort),
                              meta.permission,
                            )
                      }
                      setupTitle={agent ? "Mate setup" : undefined}
                      onDesign={!agent && meta.kind !== "design" && online ? () => setDesigning(true) : undefined}
                    >
                      {agent ? (
                        <AgentRunPickers
                          state={state}
                          actions={actions}
                          agent={agent}
                          save={agentEdit.save}
                          onHost={agentMove.pick}
                          speed={{ value: meta.serviceTier ?? STANDARD_SPEED.id, onChange: (tier) => actions.setServiceTier(meta.id, tier), nextTurn: busy }}
                        />
                      ) : (
                        <>
                          <RunPicker
                            state={state}
                            host={host}
                            value={{ engine: meta.engine, model: meta.model, effort: meta.effort }}
                            account={accountOf(meta)}
                            onChange={(c, account) =>
                              c.engine === meta.engine && account === accountOf(meta)
                                ? actions.setModel(meta.id, c.model, c.effort)
                                : actions.switchRun(meta.id, c.engine, c.model, c.effort, account)
                            }
                            speed={{ value: meta.serviceTier ?? STANDARD_SPEED.id, onChange: (tier) => actions.setServiceTier(meta.id, tier), nextTurn: busy }}
                            locked={busy || meta.status === "queued" || Boolean(meta.background?.length)}
                            handoff={
                              meta.kind || meta.automation || meta.task
                                ? { blocked: busy, onConfirm: (c, account) => actions.handoff(meta.id, c.engine, c.model, c.effort, account) }
                                : undefined
                            }
                            onManage={() => actions.go({ page: "subscriptions" })}
                          />
                          <PermissionPicker engine={meta.engine} value={meta.permission ?? "ask"} onChange={(p) => actions.setPermission(meta.id, p)} />
                        </>
                      )}
                    </Composer>
                  </div>
                )}
              </main>
              {(!noPane || tunnelsOnly || (wide && artifact) || computerOpen) && (
                <WorkPane
                  key={meta.id}
                  shown={workspaceShown || expanded}
                  connected={online}
                  actions={actions}
                  meta={meta}
                  state={state}
                  items={items}
                  closeButton={workspaceCloseButton}
                  onClose={closeWorkspace}
                  computerNonce={computerOpen ? computerNonce : 0}
                  onCloseComputer={closeComputer}
                  previews={previews}
                  file={openedFile}
                  onOpenFile={openFile}
                  onCloseFile={() => setOpenedFile(null)}
                  artifact={wide ? artifact : undefined}
                  artifactPrevious={artifactPrevious}
                  boardActivity={boardActivity}
                  artifactNonce={artifactTab?.nonce}
                  artifactOnly={noPane}
                  artifactEditPending={editPending}
                  onCloseArtifact={closeArtifact}
                  onOpenArtifact={openArtifact}
                  expanded={expanded}
                  chatOpen={canvasChat}
                  onExpand={() => (expanded ? collapseCanvas() : setCanvas(true))}
                  onChat={() => setCanvasChat(!canvasChat)}
                />
              )}
              {!wide && artifact && (
                <ArtifactSheet
                  key={artifact.id}
                  reference={artifact}
                  previous={artifactPrevious}
                  activity={boardActivity}
                  editPending={editPending}
                  actions={actions}
                  openArtifact={openArtifact}
                  onClose={closeArtifact}
                />
              )}
            </div>
          </MarkdownSession.Provider>
        </SessionImages.Provider>
      </FileLinks.Provider>
    </PreviewUrl.Provider>
  );
}
