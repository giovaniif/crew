import {
  type CSSProperties,
  createContext,
  Fragment,
  type KeyboardEvent,
  type DragEvent as ReactDragEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { AgentSessionsPage } from "./AgentSessionsPage";
import {
  AgentAvatar,
  AgentBar,
  AgentForm,
  AgentPlaces,
  AgentRequests,
  AgentRunPickers,
  AgentStart,
  AgentsPage,
  activePlaces,
  agentSettings,
  EarlierConversations,
  NewAgentRedirect,
  useAgentMove,
  useAgentSave,
} from "./AgentsPage";
import { AnchoredPopover } from "./AnchoredPopover";
import { ApprovalsPage } from "./ApprovalsPage";
import { ArtifactCard, ArtifactSheet, ArtifactView } from "./ArtifactView";
import { AutomationForm, AutomationsPage } from "./AutomationsPage";
import { accountChoices, accountLabel, accountName, accountOf, choiceOnEngine, DEFAULT_ACCOUNT } from "./accounts";
import { HOST_NAME_LIMIT, nameFromDestination } from "./addHost";
import {
  agentHost,
  agentOf,
  agentStatus,
  conversationOf,
  handleOf,
  insertMention,
  isAgentConversation,
  isEarlierConversation,
  leadingMention,
  matchAgents,
  mentionAt,
  originLabel,
} from "./agents";
import { approvalCount } from "./approvals";
import { artifactKinds } from "./artifactKinds";
import { dragHasFiles, humanSize, isInlineImage, pastedFiles, tooLarge, tooMany } from "./attach";
import { hiddenFromSidebar, runsAttention, runTime } from "./automations";
import { ConnectCard } from "./ConnectCard";
import { ConnectorsPage } from "./ConnectorsPage";
import { CopyButton } from "./CopyButton";
import {
  draftOf,
  fenceSegments,
  keepDraft,
  lineCount,
  onAppend,
  type Quote,
  quoteInComposer,
  quoteSegments,
  type Snippet,
  splitComments,
  splitQuotes,
  withQuotes,
} from "./compose";
import { DesignBriefDialog, DesignCard, DesignLive, designProgress } from "./DesignCard";
import { HandbackCard, pickedLabel } from "./DesignHandback";
import { EngineIcon } from "./EngineIcon";
import {
  addsProviders,
  canSteer,
  ENGINE_ACCOUNT,
  ENGINE_INSTALL,
  ENGINE_LABEL,
  ENGINE_LOGIN,
  ENGINE_NAME,
  ENGINES,
  modelGroups,
  modelLabel,
  modelProvider,
  modelsForAccount,
  pickerEngines,
  queuedHint,
  shownEffort,
} from "./engines";
import { AttachmentPreview, FileLinks, FileView, fileLabel } from "./FileView";
import { matePaint } from "./faces";
import { fileTarget } from "./fileLinks";
import { saveFile } from "./filePreview";
import { queueWait, size, stateText } from "./hosts";
import { SessionImages } from "./ImageGallery";
import { loadDefaults } from "./launchDefaults";
import { MarkdownSession } from "./MarkdownEditor";
import { MermaidDiagram } from "./MermaidDiagram";
import { MobileSetup, MobileSetupButton } from "./MobileSetup";
import { blockSegments, fencedBlocks, type MdTable } from "./markdown";
import { phoneTargets } from "./mobile";
import { PressureHistory, StallNote } from "./PressurePanel";
import { PeekScope, PrLink } from "./PrHoverCard";
import { ProcPane } from "./ProcPane";
import type {
  AccountEntry,
  Agent,
  ArtifactRef,
  Attachment,
  ChangedFile,
  Engine,
  EngineState,
  EngineStates,
  Host,
  HostEntry,
  Item,
  LoginProvider,
  LoginState,
  ModelInfo,
  Models,
  PendingMessage,
  Question,
  SessionMeta,
  SlackPlace,
  Status,
} from "./protocol";
import { PR_URL_SOURCE, prLink, shortLabel } from "./prPeek";
import { answersFrom, noPick, type Pick, toggle, typeOther } from "./questions";
import { ReviewPage } from "./ReviewPage";
import { ROW_LABEL, type RowState, rowState, useSeen } from "./rowState";
import { SessionHandover } from "./SessionHandover";
import { canLinkSession, SessionLinkMenu } from "./SessionLinks";
import { SessionPullRequest } from "./SessionPullRequest";
import { SessionRename } from "./SessionRename";
import { SettingsPage } from "./SettingsPage";
import { SlackIcons } from "./SlackIcon";
import { SlackBody } from "./SlackMarkup";
import { SlackConversationPage } from "./SlackPage";
import { type Choice, isAgentHome, loadChoice, loadFolder, loadHost, readRecent, rememberSession, validChoice } from "./sessionDefaults";
import { attachedImage, sessionImages } from "./sessionImages";
import { type DropTarget, dragHasSession, dropUpdate, SESSION_DRAG_TYPE } from "./sidebarDrop";
import { shownHosts, useHiddenHosts } from "./sidebarHosts";
import { type Placement, useSidebarPlacement } from "./sidebarPlacement";
import { mateOfDm, slackPlaceRoute } from "./slackInbox";
import { slackChannelMuted, slackInboxWithMutes, useMutedSlackChannels } from "./slackMute";
import { mentionedIds, mentionName, mentionParts, watchedNotice } from "./slackText";
import {
  type Actions,
  accountsOn,
  branchKey,
  cleanGroupName,
  GROUP_NAME_MAX,
  homeOn,
  hostName,
  hostOf,
  hostOnline,
  loginKey,
  modelsOn,
  type PromptSkill,
  type Route,
  routeHash,
  type State,
  sidebarLayout,
  type UploadTarget,
  usageOn,
  useYard,
} from "./store";
import { TerminalPane } from "./TerminalPane";
import { TodoProgress } from "./TodoArtifact";
import { type ActivityActor, ActivityRow, LiveActivity, StepRow, SubagentRow } from "./ToolActivity";
import { handoffLinks, layout, sessionSubagents, stillPinned } from "./thread";
import { Subscriptions, type UsageAccount, UsageBar } from "./UsageMeters";
import { useVoice } from "./useVoice";
import { type Cue, voiceCue } from "./voice";
import { WidgetFrame } from "./WidgetFrame";

export type { Choice } from "./sessionDefaults";
export { isAgentHome, loadChoice, readRecent } from "./sessionDefaults";

import { sendUpdateAction, useAppUpdate } from "./appUpdate";
import { mateThreads, placeKind, placeLabel, placeRoute, threadPreview, threadTitle } from "./mateThreads";
import { NavigationPalette } from "./NavigationPalette";
import { type Attention, historyShortcut, type NavigationEntry, navigationShortcut } from "./navigation";
import { useOffscreenUnread } from "./offscreenUnread";

export const PERMISSIONS: ({ id: Permission; label: string } & Record<Engine, string>)[] = [
  {
    id: "ask",
    label: "Ask first",
    claude: "Asks before commands and edits",
    codex: "Sandboxed to the folder, asks to go further",
    opencode: "Asks before commands, edits and web fetches",
    grok: "Asks before commands and edits",
    gemini: "Asks before commands and edits",
    antigravity: "Asks before commands and edits",
  },
  {
    id: "acceptEdits",
    label: "Accept edits",
    claude: "Edits files freely, asks before commands",
    codex: "Edits in the folder freely, asks to go further",
    opencode: "Edits files freely, asks before commands",
    grok: "Edits files freely, asks before commands",
    gemini: "Edits files freely, asks before commands",
    antigravity: "Edits files freely, asks before commands",
  },
  {
    id: "plan",
    label: "Plan only",
    claude: "Reads and plans, changes nothing",
    codex: "Read-only: looks, never changes",
    opencode: "OpenCode's plan agent: edits are refused",
    grok: "Grok's plan mode: edits are refused",
    gemini: "Edits are refused; commands ask for approval",
    antigravity: "Antigravity's plan mode: edits are refused",
  },
  {
    id: "full",
    label: "Full access",
    claude: "Never asks. Runs anything",
    codex: "No sandbox, never asks",
    opencode: "Never asks. Runs anything",
    grok: "Never asks. Runs anything",
    gemini: "Never asks. Runs anything",
    antigravity: "Never asks. Runs anything",
  },
];
export const STATUS_LABEL: Record<Status, string> = {
  idle: "Idle",
  queued: "Queued",
  running: "Running",
  needs_approval: "Needs approval",
  error: "Error",
};

export const modelName = (models: Models, engine: Engine, id: string) => {
  const model = models[engine]?.find((m) => m.id === id) ?? { id, name: id };
  return engine === "opencode" ? modelLabel(model, true) : model.name;
};
const gb = (bytes: number) => (bytes / 1024 ** 3).toFixed(bytes > 100 * 1024 ** 3 ? 0 : 1);
const pct = (n: number) => `${Math.round(n)}%`;
export const tilde = (path: string, home: string) => (home && path.startsWith(home) ? `~${path.slice(home.length)}` : path);
const capitalize = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export const setupSettings = (model: string, account: string, effort: string, permission: Permission | undefined) => ({
  model,
  effort,
  label: [model, account, capitalize(effort), (PERMISSIONS.find((p) => p.id === permission) ?? PERMISSIONS[0]).label].filter(Boolean).join(", "),
  full: permission === "full",
});

export const Icon = ({ d, size = 14, width = 2 }: { d: string; size?: number; width?: number }) => (
  <svg
    aria-hidden="true"
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={width}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d={d} />
  </svg>
);
export const PLUS = "M12 5v14M5 12h14";
export const CLOCK = "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z";
const APPROVE = "M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3ZM9 12l2 2 4-4";
export const IMPORT = "M12 3v12M7 10l5 5 5-5M5 21h14";
export const CHEVRON_RIGHT = "M9 6l6 6-6 6";
const CHEVRON_DOWN = "M6 9l6 6 6-6";
const ARROW_UP = "M12 19V5M5 12l7-7 7 7";
const ARROW_DOWN = "M12 5v14M19 12l-7 7-7-7";
export const REFRESH = "M21 12a9 9 0 1 1-3-6.7M21 4v5h-5";
export const CLOUD = "M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z";
const PAPERCLIP = "M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48";
export const FILE = "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8ZM14 3v5h5";
const CLOSE = "M18 6 6 18M6 6l12 12";
export const MORE = "M5 12h.01M12 12h.01M19 12h.01";
const REPLY = "M9 17 4 12l5-5M20 18v-2a4 4 0 0 0-4-4H4";
export const PIN = "M12 17v5M9 3h6l-1 6 4 4H6l4-4-1-6Z";
const ARCHIVE = "M3 4h18v4H3ZM5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4";
const GEAR =
  "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z";
const FOLDER_PLUS = "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM12 11v6M9 14h6";
const PENCIL = "M4 20h4L19 9l-4-4L4 16ZM13.5 6.5l4 4";
const TRASH = "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3";
const MENU = "M4 6h16M4 12h16M4 18h16";
const LEFT_PANEL = "M3 5h18v14H3ZM9 5v14";
const RIGHT_PANEL = "M3 5h18v14H3ZM15 5v14";
const MIC = "M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3ZM19 10v2a7 7 0 0 1-14 0v-2M12 19v3";
const STOP = "M7 7h10v10H7Z";
const WAVES = "M2 10v3M6 6v11M10 3v18M14 8v7M18 5v13M22 10v3";
const RUNS_MARK = { approval: "A run needs approval", working: "A run is working" } as const;
const GROUP_MARK = { approval: "A session needs approval", working: "A session is working" } as const;

function AgentView({ state, actions, id }: { state: State; actions: Actions; id: string }) {
  const agent = state.agents.find((a) => a.id === id);
  const chat = agent ? conversationOf(agent, state.sessions) : undefined;
  const asked = chat?.needsYou?.at;
  useEffect(() => {
    if (!asked) return;
    const look = () => {
      if (document.visibilityState === "visible" && document.hasFocus()) actions.agentSeen(id);
    };
    look();
    window.addEventListener("focus", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.removeEventListener("focus", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, [asked, id]);
  if (!agent) return <AgentsPage state={state} actions={actions} />;
  const host = agentHost(agent);
  if (!chat && agent.chat && host !== "local" && !Object.hasOwn(state.home, host)) {
    return (
      <div className="session">
        <main className="thread">
          <AgentBar state={state} agent={agent} actions={actions} host={host} />
          <div className="scroll">
            <div className="column">
              <div className="note" role="status">
                {hostOnline(state, host) ? "Loading conversation…" : `Waiting for ${hostName(state, host)} to reconnect.`}
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }
  const earlier = <EarlierConversations state={state} actions={actions} agent={agent} />;
  if (!chat)
    return (
      <AgentStart
        key={agent.id}
        state={state}
        actions={actions}
        agent={agent}
        earlier={
          <>
            <AgentPlaces state={state} actions={actions} agent={agent} />
            {earlier}
          </>
        }
      />
    );
  return (
    <PeekScope sessionId={chat.id} peek={actions.peekPr}>
      <SessionView key={chat.id} meta={chat} state={state} actions={actions} before={earlier} />
    </PeekScope>
  );
}

const AT = "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM16 12v1.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-3.5 7.1";
const SEARCH = "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM15.3 15.3 20 20";
const PLUG = "M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0ZM12 18v4";

export const Cloud = ({ size = 14, label }: { size?: number; label?: string }) =>
  label ? (
    <svg
      className="cloud"
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={CLOUD} />
    </svg>
  ) : (
    <span className="cloud">
      <Icon d={CLOUD} size={size} />
    </span>
  );

const SIDEBAR_W = 248;
const PANE_W = 420;
const NARROW = "(max-width: 700px)";
const WORKSPACE_NARROW = "(max-width: 1100px)";

const DrawerContext = createContext<{ open: boolean; show(trigger: HTMLButtonElement): void }>({ open: false, show: () => {} });

export function App() {
  const { state: yardState, actions, navigation } = useYard();
  const muted = useMutedSlackChannels();
  const personal = yardState.slack?.personalInbox === true;
  const inboxOnline = personal && yardState.connected && (!yardState.slackFrom || hostOnline(yardState, yardState.slackFrom));
  useEffect(() => {
    if (!inboxOnline || !muted.size) return;
    for (const c of yardState.slackInbox) {
      if (c.muted === null && slackChannelMuted(c, muted)) actions.slackMute(c.team, c.id, true, true);
    }
  }, [actions, inboxOnline, muted, yardState.slackInbox]);
  const slackInbox = personal
    ? slackInboxWithMutes(yardState.slackInbox, muted)
    : yardState.slackInbox.filter((c) => mateOfDm(c, yardState.agents, yardState.slack?.agentApps));
  const state = { ...yardState, slackInbox };
  const { route } = state;
  const slackSessions = new Set(state.slack?.places?.map((p) => p.sessionId));
  const sidebarSessions = Object.values(state.sessions).filter((s) => {
    if (hiddenFromSidebar(s)) return false;
    if (s.slackPlace || slackSessions.has(s.id)) return !!s.pinned;
    return !isAgentConversation(s, state.agents);
  });
  const sessionLayout = sidebarLayout(sidebarSessions);
  const [draftUsageAccount, setDraftUsageAccount] = useState<UsageAccount>();
  const visibleHosts = shownHosts(["local", ...state.hosts.map((host) => host.id)], useHiddenHosts());
  const agentChat = route.page === "agent" ? state.agents.find((a) => a.id === route.id)?.chat : undefined;
  const seen = useSeen(
    state.sessions,
    route.page === "session" ? route.id : route.page === "slack" ? (route.work ?? null) : (agentChat ?? null),
    state.restore,
  );
  const markFor = (session: SessionMeta) => rowState(session, seen.seenAt(session.id), hostOnline(state, hostOf(session)), seen.isUnread(session.id));
  const attentionFor = (session: SessionMeta): Attention | undefined => {
    const mark = markFor(session);
    const online = mark !== "offline";
    if (online && (session.needsYou || mark === "approval" || mark === "connector")) return "Needs attention";
    if (mark === "answered") return "Answered";
    if (mark === "unread") return "Unread";
  };
  const selectedSession = route.page === "session" ? state.sessions[route.id] : agentChat ? state.sessions[agentChat] : undefined;
  const selectedUsageAccount = selectedSession
    ? { host: hostOf(selectedSession), engine: selectedSession.engine, account: accountOf(selectedSession) }
    : route.page === "new"
      ? draftUsageAccount
      : undefined;
  const usage = {
    sources: visibleHosts.map((host) => ({
      host,
      name: hostName(state, host),
      usage: usageOn(state, host),
      accounts: accountsOn(state, host),
      engines: state.engines[host],
      online: hostOnline(state, host),
    })),
    selected: selectedUsageAccount,
    onManageAccounts: () => actions.go({ page: "connectors" }),
    onManage: (host: string) => actions.go({ page: "hosts", host, tab: "engines" }),
    onRefresh: actions.refreshUsage,
    onReset: actions.resetUsage,
  };
  const [importing, setImporting] = useState(false);
  const [navigating, setNavigating] = useState(false);
  const navigationOrigin = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!navigating && navigationOrigin.current?.isConnected && document.activeElement === document.body)
      navigationOrigin.current.focus({ preventScroll: true });
  }, [navigating]);
  const nativeMenu = (window as any).__CREW_APP_MENU__ === true;
  const appUpdate = useAppUpdate();
  const [sidebarW, setSidebarW] = useWidth("yard.sidebarWidth", SIDEBAR_W);
  const [sidebarCollapsed, setSidebarCollapsed] = usePanelCollapsed("yard.sidebarCollapsed");
  const narrow = useMedia(NARROW);
  const sidebarHidden = !narrow && sidebarCollapsed;
  const sidebarCollapseLabel = narrow ? "Close sessions" : "Collapse sessions sidebar";
  const sidebarExpandButton = useRef<HTMLButtonElement>(null);
  const sidebarCollapseButton = useRef<HTMLButtonElement>(null);
  const drawerTrigger = useRef<HTMLButtonElement>(null);
  const [drawer, setDrawer] = useState(false);
  const closeDrawer = () => {
    setDrawer(false);
    requestAnimationFrame(() => drawerTrigger.current?.focus({ preventScroll: true }));
  };
  const toggleSidebar = () => {
    const nextButton = sidebarCollapsed ? sidebarCollapseButton : sidebarExpandButton;
    setSidebarCollapsed(!sidebarCollapsed);
    requestAnimationFrame(() => nextButton.current?.focus({ preventScroll: true }));
  };
  const openNavigation = () => {
    if (!navigating) navigationOrigin.current = document.activeElement as HTMLElement | null;
    setDrawer(false);
    setImporting(false);
    setNavigating(true);
  };
  const openImport = () => {
    setDrawer(false);
    setNavigating(false);
    setImporting(true);
  };
  const pickNavigation = (entry: NavigationEntry) => {
    setNavigating(false);
    if (entry.action === "import") openImport();
    else if (entry.route) actions.go(entry.route);
  };
  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => {
      if (!navigationShortcut(e, /Mac|iPhone|iPad/.test(navigator.platform))) return;
      e.preventDefault();
      e.stopPropagation();
      if (navigating) setNavigating(false);
      else openNavigation();
    };
    const menu = (e: Event) => {
      setDrawer(false);
      switch ((e as CustomEvent).detail) {
        case "navigation":
          openNavigation();
          break;
        case "import":
          openImport();
          break;
        case "settings":
          setNavigating(false);
          setImporting(false);
          actions.go({ page: "settings" });
          break;
      }
    };
    window.addEventListener("keydown", key, true);
    window.addEventListener("crew:navigate", menu);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("crew:navigate", menu);
    };
  }, [actions, navigating]);
  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const terminal = e.target instanceof Element && !!e.target.closest(".xterm");
      const way = historyShortcut(e, /Mac|iPhone|iPad/.test(navigator.platform), terminal);
      if (!way) return;
      e.preventDefault();
      if (way === "back" && navigation.back) history.back();
      if (way === "forward" && navigation.forward) history.forward();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [navigation.back, navigation.forward]);
  useEscape(drawer, closeDrawer);
  useEffect(() => {
    const mq = window.matchMedia(NARROW);
    const onChange = () => setDrawer(false);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const where = routeHash(route);
  useEffect(() => setDrawer(false), [where]);
  const errorsSeen = useRef(state.errorCount);
  useEffect(() => {
    if (state.errorCount === errorsSeen.current) return;
    errorsSeen.current = state.errorCount;
    if (drawer) closeDrawer();
  }, [state.errorCount]);
  const drawerCtx = useMemo(
    () => ({
      open: drawer,
      show: (trigger: HTMLButtonElement) => {
        drawerTrigger.current = trigger;
        setDrawer(true);
      },
    }),
    [drawer],
  );
  const sidebarActions = useMemo<Actions>(
    () => ({
      ...actions,
      go: (r: Route) => {
        setDrawer(false);
        actions.go(r);
      },
    }),
    [actions],
  );
  const draggedSession = useRef<string | null>(null);
  useEffect(() => {
    const guard = (e: DragEvent) => {
      if (dragHasFiles(e.dataTransfer)) e.preventDefault();
    };
    window.addEventListener("dragover", guard);
    window.addEventListener("drop", guard);
    return () => {
      window.removeEventListener("dragover", guard);
      window.removeEventListener("drop", guard);
    };
  }, []);
  return (
    <HistoryContext.Provider value={navigation}>
      <DrawerContext.Provider value={drawerCtx}>
        <div className={`app ${drawer ? "drawer-open" : ""}`} inert={navigating || undefined} style={{ "--sidebar-w": `${sidebarW}px` } as CSSProperties}>
          <Sidebar
            state={state}
            seen={seen}
            actions={sidebarActions}
            sessions={sidebarSessions}
            dragRef={draggedSession}
            layout={sessionLayout}
            open={drawer}
            hidden={sidebarHidden}
            nativeMenu={nativeMenu}
            onImport={openImport}
            onNavigate={openNavigation}
            collapseControl={
              <button
                type="button"
                ref={sidebarCollapseButton}
                className="btn-icon sidebar-collapse"
                aria-label={sidebarCollapseLabel}
                title={sidebarCollapseLabel}
                aria-controls="sidebar"
                aria-expanded={true}
                onClick={narrow ? closeDrawer : toggleSidebar}
              >
                <Icon d={narrow ? CLOSE : LEFT_PANEL} size={18} />
              </button>
            }
          />
          {drawer && <div className="drawer-backdrop" aria-hidden="true" onClick={closeDrawer} />}
          {sidebarHidden ? (
            <SidebarRail
              state={state}
              actions={actions}
              seen={seen}
              layout={sessionLayout}
              nativeMenu={nativeMenu}
              onImport={openImport}
              expand={
                <button
                  type="button"
                  ref={sidebarExpandButton}
                  className="btn-icon rail-expand"
                  aria-label="Expand sessions sidebar"
                  title="Expand sessions sidebar"
                  aria-controls="sidebar"
                  aria-expanded={false}
                  onClick={toggleSidebar}
                >
                  <Icon d={LEFT_PANEL} size={18} />
                </button>
              }
            />
          ) : (
            <Resizer
              width={sidebarW}
              min={180}
              max={480}
              initial={SIDEBAR_W}
              dir={1}
              cssVar="--sidebar-w"
              label="Resize the sessions sidebar"
              onWidth={setSidebarW}
            />
          )}
          <div className="main" inert={drawer || undefined}>
            {!state.connected && <div className="banner">yardd is not reachable. Reconnecting.</div>}
            {state.error && (
              <div className="banner banner-error">
                <span>{state.error}</span>
                <button type="button" className="btn-text" onClick={actions.dismissError}>
                  Dismiss
                </button>
              </div>
            )}
            {state.notice && !state.error && (
              <div className="banner banner-notice">
                <span>{state.notice}</span>
                <button type="button" className="btn-text" onClick={actions.dismissError}>
                  Dismiss
                </button>
              </div>
            )}
            {appUpdate.update && (
              <div className="banner banner-notice app-update" role="status">
                <span>
                  Crew {appUpdate.update.version} is {appUpdate.update.ready ? "ready" : "available"}.
                </span>
                <span className="app-update-actions">
                  <button type="button" className="btn-text" onClick={() => sendUpdateAction("notes")}>
                    What's new
                  </button>
                  <button type="button" className="btn-text" onClick={() => sendUpdateAction(appUpdate.update!.ready ? "restart" : "notes")}>
                    {appUpdate.update.ready ? "Restart" : "Update"}
                  </button>
                  <button type="button" className="btn-text" onClick={appUpdate.dismiss}>
                    Later
                  </button>
                </span>
              </div>
            )}
            {route.page === "new" && (
              <>
                <header className="bar new-bar">
                  <MenuButton />
                  <h2 className="label-narrow">New session</h2>
                  <span className="spacer" />
                  <button type="button" className="btn-icon new-connectors-shortcut" aria-label="Connectors" onClick={() => actions.go({ page: "connectors" })}>
                    <Icon d={PLUG} size={17} />
                  </button>
                  <MobileSetupButton mobile={state.mobile} hostMobile={state.hostMobile} open={() => actions.go({ page: "hosts" })} />
                </header>
                {route.parent && !state.sessions[route.parent] ? (
                  <p className="new muted">{state.connected ? "Parent session unavailable." : "Loading parent session…"}</p>
                ) : (
                  <NewSession
                    key={route.parent ?? "new"}
                    parent={route.parent ? state.sessions[route.parent] : undefined}
                    state={state}
                    actions={actions}
                    onUsageAccount={setDraftUsageAccount}
                  />
                )}
              </>
            )}
            {route.page === "agents" && <AgentsPage state={state} actions={actions} />}
            {route.page === "agent" && <AgentView state={state} actions={actions} id={route.id} />}
            {route.page === "agentSessions" && <AgentSessionsPage key={route.id} state={state} actions={actions} id={route.id} />}
            {route.page === "agentEdit" &&
              (route.id === "new" ? (
                <NewAgentRedirect state={state} actions={actions} />
              ) : state.agents.some((a) => a.id === route.id) ? (
                <AgentForm key={route.id} state={state} actions={actions} id={route.id} />
              ) : (
                <AgentsPage state={state} actions={actions} />
              ))}
            {route.page === "hosts" && <Hosts state={state} actions={actions} />}
            {route.page === "subscriptions" && <SubscriptionsPage state={state} actions={actions} />}
            {route.page === "sessions" && <SessionsPage state={state} actions={actions} />}
            {route.page === "archivedSessions" && <ArchivedSessionsPage state={state} actions={actions} seen={seen} sessions={sessionLayout.archived} />}
            {route.page === "settings" && <SettingsPage state={state} actions={actions} />}
            {route.page === "automations" && <AutomationsPage state={state} actions={actions} />}
            {route.page === "approvals" && <ApprovalsPage state={state} actions={actions} />}
            {route.page === "slack" && !personal && state.slack && (
              <button type="button" className="btn" onClick={() => actions.go({ page: "agents" })}>
                Open mates
              </button>
            )}
            {route.page === "slack" && personal && (
              <SlackConversationPage
                key={`${route.team}/${route.channel}`}
                state={state}
                actions={actions}
                team={route.team}
                channel={route.channel}
                thread={route.thread}
                focus={route.focus}
                work={route.work}
                markFor={markFor}
                renderWork={(meta) => (
                  <PeekScope sessionId={meta.id} peek={actions.peekPr}>
                    <SessionView key={meta.id} meta={meta} state={state} actions={actions} embedded />
                  </PeekScope>
                )}
              />
            )}
            {route.page === "connectors" && <ConnectorsPage state={state} actions={actions} />}
            {route.page === "automation" &&
              (route.id === "new" || state.automations[route.host]?.some((a) => a.id === route.id) ? (
                <AutomationForm key={`${route.host}/${route.id}`} state={state} actions={actions} host={route.host} id={route.id} />
              ) : (
                <AutomationsPage state={state} actions={actions} />
              ))}
            {route.page === "review" && state.sessions[route.id] && (
              <ReviewPage key={route.id} meta={state.sessions[route.id]} state={state} actions={actions} menu={<MenuButton />} />
            )}
            {route.page === "session" && state.sessions[route.id] && (
              <PeekScope sessionId={route.id} peek={actions.peekPr}>
                <SessionView key={route.id} meta={state.sessions[route.id]} state={state} actions={actions} draggedSession={draggedSession} />
              </PeekScope>
            )}
            <UsageBar {...usage} hostStatus={visibleHosts.map((id) => <HostStatusChip key={id} state={state} actions={actions} id={id} />)} />
          </div>
        </div>
        {navigating && (
          <NavigationPalette
            state={state}
            actions={actions}
            markFor={markFor}
            attention={attentionFor}
            onPick={pickNavigation}
            onClose={() => setNavigating(false)}
          />
        )}
        {importing && <ImportDialog state={state} actions={actions} onClose={() => setImporting(false)} />}
        <SlackIcons state={state} actions={actions} />
      </DrawerContext.Provider>
    </HistoryContext.Provider>
  );
}

export function MenuButton() {
  const { open, show } = useContext(DrawerContext);
  return (
    <div className="bar-lead">
      <button
        type="button"
        className="btn-icon menu-button"
        aria-label="Open sessions"
        aria-controls="sidebar"
        aria-expanded={open}
        onClick={(event) => show(event.currentTarget)}
      >
        <Icon d={MENU} size={18} />
      </button>
      <HistoryControls />
    </div>
  );
}

const HistoryContext = createContext<{ back: boolean; forward: boolean }>({ back: false, forward: false });

export function HistoryControls() {
  const navigation = useContext(HistoryContext);
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  return (
    <nav className="history-controls history-bar" aria-label="Navigation history">
      <button
        type="button"
        className="btn-icon"
        aria-label="Go back"
        title={`Go back (${mac ? "⌘[" : "Ctrl ["})`}
        aria-keyshortcuts={mac ? "Meta+[" : "Control+["}
        disabled={!navigation.back}
        onClick={() => history.back()}
      >
        <Icon d="M15 6l-6 6 6 6" size={16} />
      </button>
      <button
        type="button"
        className="btn-icon"
        aria-label="Go forward"
        title={`Go forward (${mac ? "⌘]" : "Ctrl ]"})`}
        aria-keyshortcuts={mac ? "Meta+]" : "Control+]"}
        disabled={!navigation.forward}
        onClick={() => history.forward()}
      >
        <Icon d={CHEVRON_RIGHT} size={16} />
      </button>
    </nav>
  );
}

function usePanelCollapsed(key: string): [boolean, (collapsed: boolean) => void] {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(key) === "true";
    } catch {
      return false;
    }
  });
  const set = (value: boolean) => {
    setCollapsed(value);
    try {
      localStorage.setItem(key, String(value));
    } catch {}
  };
  return [collapsed, set];
}

export function useWidth(key: string, initial: number): [number, (w: number) => void] {
  const [width, setWidth] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(key));
      return saved > 0 ? saved : initial;
    } catch {
      return initial;
    }
  });
  const set = (w: number) => {
    setWidth(w);
    try {
      localStorage.setItem(key, String(Math.round(w)));
    } catch {}
  };
  return [width, set];
}

export function Resizer(props: {
  width: number;
  min: number;
  max: number;
  initial: number;
  dir: 1 | -1;
  cssVar: string;
  label: string;
  onWidth(w: number): void;
}) {
  const { width, min, max, dir, onWidth } = props;
  const clamp = (w: number) => Math.min(Math.max(w, min), Math.max(min, max));
  const [dragging, setDragging] = useState(false);
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    setDragging(true);
    let w = startW;
    const move = (ev: PointerEvent) => {
      w = clamp(startW + dir * (ev.clientX - startX));
      el.parentElement?.style.setProperty(props.cssVar, `${w}px`);
    };
    const up = () => {
      onWidth(w);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      setDragging(false);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  return (
    <div
      className={`resizer resizer-${dir === 1 ? "right" : "left"} ${dragging ? "dragging" : ""}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={props.label}
      aria-valuenow={Math.round(width)}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onDoubleClick={() => onWidth(props.initial)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 48 : 16;
        if (e.key === "ArrowLeft") onWidth(clamp(width - dir * step));
        else if (e.key === "ArrowRight") onWidth(clamp(width + dir * step));
        else return;
        e.preventDefault();
      }}
    />
  );
}

export function RowMark({ state }: { state: RowState }) {
  return (
    <span className={`mark mark-${state}`} aria-hidden="true">
      {state === "approval" && <span className="mark-bang">!</span>}
    </span>
  );
}

interface RowDrag {
  dragging: boolean;
  start(id: string): void;
  end(): void;
}

function agentRowInfo(state: State, agent: Agent, seen: ReturnType<typeof useSeen>) {
  const host = agentHost(agent);
  const online = host === "local" || hostOnline(state, host);
  const chat = conversationOf(agent, state.sessions);
  const status = agentStatus(agent, state.sessions, Date.now(), chat ? seen.seenAt(chat.id) : Infinity, online ? undefined : hostName(state, host));
  const asks = !!(agent.request?.cwd || agent.request?.permission || agent.request?.slack) || !!chat?.needsYou;
  const unread = !!chat && seen.isUnread(chat.id);
  const mark: RowState = !chat ? (online ? "idle" : "offline") : asks && online ? "approval" : rowState(chat, seen.seenAt(chat.id), online, unread);
  const where = host === "local" ? "" : `On ${hostName(state, host)}`;
  const detail = [agent.about, where, asks ? "Asks you for something" : unread ? "Unread" : status.text].filter(Boolean).join(" · ");
  return { host, online, chat, asks, unread, mark, where, detail };
}

function AgentRow({
  state,
  actions,
  agent,
  active,
  seen,
  menu,
  route,
}: {
  route: Route;
  state: State;
  actions: Actions;
  agent: Agent;
  active: boolean;
  seen: ReturnType<typeof useSeen>;
  menu(read?: SidebarReadAction): ReactNode;
}) {
  const { online, chat, asks, unread, mark, where, detail } = agentRowInfo(state, agent, seen);
  const threads = mateThreads(activePlaces(state, agent), agent.id);
  const threadCount = `${threads.length} Slack ${threads.length === 1 ? "thread" : "threads"}`;
  const current = route.page === "session" ? route.id : undefined;
  const [view, setView] = useState<"closed" | "recent" | "all">("closed");
  const open = view !== "closed" && threads.length > 0;
  const selected = current && threads.some((place) => place.sessionId === current);
  const marked = unread || mark === "answered";
  return (
    <>
      <div className={`session-item agent-item${threads.length ? " has-threads" : ""}`}>
        {threads.length > 0 && (
          <button
            type="button"
            className="agent-thread-toggle"
            aria-expanded={open}
            aria-label={`${threadCount} for ${agent.name}`}
            title={`${open ? "Hide" : "Show"} ${threadCount}`}
            onClick={() => setView(open ? "closed" : "recent")}
          >
            <span className={`tool-chevron ${open ? "open" : ""}`}>
              <Icon d={CHEVRON_RIGHT} size={12} />
            </span>
          </button>
        )}
        <button
          type="button"
          className={`session-row agent-row ${active || (!open && selected) ? "active" : ""} ${online ? "" : "offline"} ${mark === "answered" || mark === "unread" ? "unread" : ""}`}
          title={detail}
          onClick={() => {
            if (chat) seen.markRead(chat.id);
            actions.go({ page: "agent", id: agent.id });
          }}
        >
          <span className="row-engine row-agent-face">
            <AgentAvatar agent={agent} size="sm" busy={mark === "working"} />
            <RowMark state={mark} />
          </span>
          <span className="session-text">
            <span className="session-title">{agent.name}</span>
            <span className="sr-only">
              {" · "}
              <span className={`row-status row-status-${mark}`}>{asks ? "Asks you for something" : ROW_LABEL[mark]}</span>
              {where && ` · ${where}`}
            </span>
          </span>
        </button>
        {menu(
          chat
            ? {
                marked,
                toggle: () => (marked ? seen.markRead(chat.id) : seen.markUnread(chat.id)),
              }
            : undefined,
        )}
      </div>
      {open && (
        <MateThreadList
          agent={agent}
          threads={threads}
          current={current}
          actions={actions}
          all={view === "all"}
          toggle={() => setView(view === "all" ? "recent" : "all")}
        />
      )}
    </>
  );
}

function MateThreadList({
  agent,
  threads,
  current,
  actions,
  all,
  toggle,
}: {
  agent: Agent;
  threads: SlackPlace[];
  current?: string;
  actions: Actions;
  all: boolean;
  toggle(): void;
}) {
  const recent = threadPreview(threads, current);
  const more = threads.length - recent.length;
  return (
    <div className="agent-threads" role="group" aria-label={`${agent.name}'s Slack threads`}>
      {(all ? threads : recent).map((place) => {
        const to = placeRoute(place);
        if (!to) return null;
        const { subject, channel } = threadTitle(place);
        const active = current === place.sessionId;
        return (
          <button
            type="button"
            key={place.sessionId}
            className={`agent-thread ${active ? "active" : ""}`}
            aria-current={active ? "page" : undefined}
            title={placeLabel(place)}
            onClick={() => actions.go(to)}
          >
            <span className="agent-thread-name">{subject}</span>
            <span className="agent-thread-meta">
              <span className="agent-thread-channel">{channel ?? placeKind(place) ?? "Slack"}</span>
              <time dateTime={new Date(place.at).toISOString()}>{runTime(place.at, Date.now())}</time>
            </span>
          </button>
        );
      })}
      {more > 0 && (
        <button type="button" className="agent-thread-more" aria-expanded={all} onClick={toggle}>
          {all ? "Show fewer" : `Show ${more} more`}
        </button>
      )}
    </div>
  );
}

function SessionRow({
  state,
  actions,
  session: s,
  active,
  groups,
  seenAt,
  unread,
  onUnread,
  onRead,
  drag,
}: {
  state: State;
  actions: Actions;
  session: SessionMeta;
  active: boolean;
  groups: string[];
  seenAt: number;
  unread: boolean;
  onUnread(): void;
  onRead(): void;
  drag?: RowDrag;
}) {
  const host = hostOf(s);
  const online = host === "local" || hostOnline(state, host);
  const mark = rowState(s, seenAt, online, unread);
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [groupPage, setGroupPage] = useState<"list" | "new" | "links" | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [handingOver, setHandingOver] = useState(false);
  const [newGroup, setNewGroup] = useState("");
  const more = useRef<HTMLButtonElement>(null);
  const close = () => {
    setMenu(false);
    setConfirm(false);
    setGroupPage(null);
    setNewGroup("");
  };
  const rowAccount = accountLabel(accountsOn(state, host), s);
  const rowFrames = s.kind === "design" && s.design ? designProgress(s.design, s.status === "running") : null;
  const rowLimited = s.kind === "design" && !!s.design?.limit && !s.design.continuedIn && s.status !== "running";
  const rowPicked = s.kind === "design" && s.design ? pickedLabel(s.design) : null;
  const rowAgent = agentOf(state.agents, s);
  const rowModel = modelName(modelsOn(state, host), s.engine, s.model);
  const handoffSource = s.handoffFrom && Object.values(state.sessions).find((candidate) => candidate.handoffKey === s.handoffFrom);
  const parentTitle = s.parent ? state.sessions[s.parent]?.title : handoffSource ? handoffSource.title : undefined;
  const isLinked = !!(s.parent || s.handoffFrom);
  const linkLabel = parentTitle ? `Linked to ${parentTitle}` : "Linked session";
  const rowDetail = [
    rowAgent ? rowAgent.name : rowModel,
    ROW_LABEL[mark],
    rowAccount,
    isLinked ? linkLabel : "",
    host !== "local" ? `Runs on ${hostName(state, host)}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const worktree = !!(s.branch && s.repo);
  const remove = (removeWorktree: boolean) => {
    close();
    actions.remove(s.id, removeWorktree);
  };
  const moveTo = (group: string | null) => {
    close();
    actions.setGroup(s.id, group);
  };
  return (
    <div
      className={`session-item ${menu ? "menu-open" : ""} ${drag?.dragging ? "dragging" : ""}`}
      draggable={!!drag && online && !s.archived}
      onDragStart={(e) => {
        if (!drag) return;
        e.dataTransfer.setData(SESSION_DRAG_TYPE, s.id);
        e.dataTransfer.effectAllowed = "move";
        close();
        drag.start(s.id);
      }}
      onDragEnd={() => drag?.end()}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu(true);
      }}
    >
      <button
        type="button"
        className={`session-row ${active ? "active" : ""} ${online ? "" : "offline"} ${mark === "answered" || mark === "unread" ? "unread" : ""}`}
        title={rowDetail}
        onClick={() => {
          onRead();
          actions.go({ page: "session", id: s.id });
        }}
      >
        <span className="row-engine">
          <EngineIcon engine={s.engine} size={16} />
          <RowMark state={mark} />
        </span>
        <span className="session-text">
          <span className="session-title">{s.title}</span>
          <span className="sr-only">
            {" · "}
            {s.kind === "design" && "design · "}
            {rowAgent ? rowAgent.name : rowModel} · <span className={`row-status row-status-${mark}`}>{ROW_LABEL[mark]}</span>
            {rowAccount && <span className="row-account"> · {rowAccount}</span>}
            {rowFrames && rowFrames.total > 0 && ` · ${rowFrames.done} of ${rowFrames.total} frames`}
            {rowLimited && " · out of usage"}
            {rowPicked && ` · ${rowPicked}`}
          </span>
        </span>
        {isLinked && s.kind !== "design" && (
          <span className="row-link-mark" role="img" aria-label={linkLabel}>
            <Icon d={BRANCH} size={13} />
          </span>
        )}
        {rowLimited ? (
          <span className="row-frames warn" aria-hidden="true">
            Out of usage
          </span>
        ) : rowPicked ? (
          <span className={`row-frames ${s.design?.picked?.status === "done" ? "ok" : ""}`} aria-hidden="true">
            {rowPicked}
          </span>
        ) : (
          rowFrames &&
          rowFrames.total > 0 && (
            <span className="row-frames" aria-hidden="true">
              {rowFrames.done}/{rowFrames.total}
            </span>
          )
        )}
      </button>
      <button
        type="button"
        className="btn-icon row-archive"
        aria-label={`${s.archived ? "Restore" : "Archive"} ${s.title}`}
        title={s.archived ? "Restore" : "Archive"}
        disabled={!online}
        onClick={() => actions.setArchived(s.id, !s.archived)}
      >
        <Icon d={ARCHIVE} size={15} />
      </button>
      <button
        type="button"
        ref={more}
        className="btn-icon row-more"
        aria-label={`Actions for ${s.title}`}
        aria-haspopup="menu"
        aria-expanded={menu}
        onClick={() => (menu ? close() : setMenu(true))}
      >
        <Icon d={MORE} size={16} />
      </button>
      {renaming && <SessionRename anchor={more} title={s.title} onSave={(title) => actions.rename(s.id, title)} onClose={() => setRenaming(false)} />}
      {handingOver && <SessionHandover anchor={more} session={s} state={state} actions={actions} onClose={() => setHandingOver(false)} />}
      {menu && (
        <AnchoredPopover anchor={more} label={`Actions for ${s.title}`} variant="row-menu" onClose={close}>
          {groupPage === "links" ? (
            <SessionLinkMenu
              session={s}
              sessions={state.sessions}
              actions={actions}
              online={online}
              close={close}
              back={() => setGroupPage(null)}
              hostName={(id) => hostName(state, id)}
            />
          ) : groupPage === "list" ? (
            <>
              <div className="row-menu-note">Move to group</div>
              {groups
                .filter((g) => g !== s.group)
                .map((g) => (
                  <button type="button" key={g} className="picker-item menu-item" role="menuitem" onClick={() => moveTo(g)}>
                    <Icon d={FOLDER} size={14} />
                    <span className="menu-label">{g}</span>
                  </button>
                ))}
              <button type="button" className="picker-item menu-item" role="menuitem" onClick={() => setGroupPage("new")}>
                <Icon d={FOLDER_PLUS} size={14} />
                New group…
              </button>
            </>
          ) : groupPage === "new" ? (
            <form
              className="row-menu-form"
              onSubmit={(e) => {
                e.preventDefault();
                const name = cleanGroupName(newGroup);
                if (name) moveTo(name);
              }}
            >
              <input
                className="field"
                autoFocus
                aria-label="Group name"
                placeholder="Group name"
                maxLength={GROUP_NAME_MAX}
                value={newGroup}
                onChange={(e) => setNewGroup(e.target.value)}
              />
            </form>
          ) : !confirm ? (
            <>
              <button
                type="button"
                className="picker-item menu-item"
                role="menuitem"
                disabled={!online}
                onClick={() => {
                  close();
                  setRenaming(true);
                }}
              >
                <Icon d={PENCIL} size={14} />
                Rename…
              </button>
              <button
                type="button"
                className="picker-item menu-item"
                role="menuitem"
                disabled={!online}
                onClick={() => {
                  close();
                  setHandingOver(true);
                }}
              >
                <Icon d="M5 5v8a3 3 0 0 0 3 3h11m-5-5 5 5-5 5" />
                Handover…
              </button>
              <button type="button" className="picker-item menu-item" role="menuitem" onClick={() => setGroupPage("links")}>
                <Icon d={BRANCH} size={14} />
                <span className="menu-label">Linked sessions…</span>
              </button>
              <button
                type="button"
                className="picker-item menu-item"
                role="menuitem"
                onClick={() => {
                  unread || mark === "answered" ? onRead() : onUnread();
                  close();
                }}
              >
                <Icon d={unread || mark === "answered" ? CHECK : "M4 6h16v12H4ZM4 6l8 6 8-6"} size={14} />
                {unread || mark === "answered" ? "Mark as read" : "Mark as unread"}
              </button>
              {!s.archived && (
                <button
                  type="button"
                  className="picker-item menu-item"
                  role="menuitem"
                  disabled={!online}
                  onClick={() => {
                    actions.setPinned(s.id, !s.pinned);
                    close();
                  }}
                >
                  <Icon d={PIN} size={14} />
                  {s.pinned ? "Unpin" : "Pin"}
                </button>
              )}
              {!s.archived && (
                <button type="button" className="picker-item menu-item" role="menuitem" disabled={!online} onClick={() => setGroupPage("list")}>
                  <Icon d={FOLDER} size={14} />
                  Move to group…
                </button>
              )}
              {!s.archived && s.group && (
                <button type="button" className="picker-item menu-item" role="menuitem" disabled={!online} onClick={() => moveTo(null)}>
                  <Icon d={CLOSE} size={14} />
                  Remove from group
                </button>
              )}
              <button
                type="button"
                className="picker-item menu-item"
                role="menuitem"
                disabled={!online}
                onClick={() => {
                  actions.setArchived(s.id, !s.archived);
                  close();
                }}
              >
                <Icon d={ARCHIVE} size={14} />
                {s.archived ? "Restore" : "Archive"}
              </button>
              <div className="menu-divider" />
              <button type="button" className="picker-item menu-item danger" role="menuitem" disabled={!online} onClick={() => setConfirm(true)}>
                <Icon d={TRASH} size={14} />
                Delete…
              </button>
            </>
          ) : (
            <>
              <div className="row-menu-note">
                {s.status === "running" || s.status === "needs_approval" ? "It is still working; deleting stops it. " : ""}
                This can't be undone.
              </div>
              <button type="button" className="picker-item menu-item danger" role="menuitem" onClick={() => remove(false)}>
                {worktree ? "Delete, keep the worktree" : "Delete session"}
              </button>
              {worktree && (
                <button type="button" className="picker-item menu-item danger" role="menuitem" onClick={() => remove(true)}>
                  Delete and remove the worktree
                </button>
              )}
              <button type="button" className="picker-item menu-item" role="menuitem" onClick={() => setConfirm(false)}>
                Cancel
              </button>
            </>
          )}
        </AnchoredPopover>
      )}
    </div>
  );
}

const SPRING_OPEN_MS = 600;

function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setMatches(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [query]);
  return matches;
}

const COLLAPSED_KEY = "yard.groups.collapsed";
const SECTIONS_KEY = "yard.sidebar.collapsed";
function useCollapsedGroups(key = COLLAPSED_KEY): [Set<string>, (name: string) => void] {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "[]");
      return new Set(Array.isArray(saved) ? saved.filter((n) => typeof n === "string") : []);
    } catch {
      return new Set();
    }
  });
  const toggle = (name: string) =>
    setCollapsed((was) => {
      const next = new Set(was);
      if (!next.delete(name)) next.add(name);
      localStorage.setItem(key, JSON.stringify([...next]));
      return next;
    });
  return [collapsed, toggle];
}

export function SectionToggle({ label, open, onToggle, children }: { label: string; open: boolean; onToggle(): void; children?: ReactNode }) {
  return (
    <button type="button" className="list-head list-toggle section-toggle" aria-expanded={open} aria-label={label} onClick={onToggle}>
      <span>{label}</span>
      <span className={`tool-chevron ${open ? "open" : ""}`}>
        <Icon d={CHEVRON_RIGHT} size={11} />
      </span>
      {children}
    </button>
  );
}

function GroupHead({
  name,
  count,
  open,
  onToggle,
  onMove,
  mark,
}: {
  name: string;
  count: number;
  open: boolean;
  onToggle(): void;
  onMove(group: string | null): void;
  mark: "approval" | "working" | null;
}) {
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(name);
  const more = useRef<HTMLButtonElement>(null);
  const close = () => {
    setMenu(false);
  };
  const done = useRef(false);
  const rename = () => {
    if (done.current) return;
    done.current = true;
    const next = cleanGroupName(draft);
    setRenaming(false);
    if (!next || next === name) return;
    onMove(next);
  };
  return (
    <div className={`group-head session-item ${menu ? "menu-open" : ""}`}>
      {renaming ? (
        <input
          className="field group-rename"
          autoFocus
          aria-label="Group name"
          maxLength={GROUP_NAME_MAX}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => e.target.select()}
          onBlur={rename}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              rename();
            } else if (e.key === "Escape") {
              done.current = true;
              setRenaming(false);
            }
          }}
        />
      ) : (
        <button type="button" className="list-head list-toggle group-toggle" aria-expanded={open} onClick={onToggle}>
          <span className={`tool-chevron ${open ? "open" : ""}`}>
            <Icon d={CHEVRON_RIGHT} size={11} />
          </span>
          <span className="group-name">{name}</span>
          <span className="muted">{count}</span>
          {!open && mark && (
            <span
              className={`dot ${mark === "approval" ? "dot-needs_approval" : "dot-running"}`}
              role="img"
              aria-label={GROUP_MARK[mark]}
              title={GROUP_MARK[mark]}
            />
          )}
        </button>
      )}
      {!renaming && (
        <button
          type="button"
          ref={more}
          className="btn-icon row-more"
          aria-label={`Actions for group ${name}`}
          aria-haspopup="menu"
          aria-expanded={menu}
          onClick={() => (menu ? close() : setMenu(true))}
        >
          <Icon d={MORE} size={16} />
        </button>
      )}
      {menu && (
        <AnchoredPopover anchor={more} label={`Actions for group ${name}`} variant="row-menu" onClose={close}>
          <button
            type="button"
            className="picker-item menu-item"
            role="menuitem"
            onClick={() => {
              close();
              setDraft(name);
              done.current = false;
              setRenaming(true);
            }}
          >
            <Icon d={PENCIL} size={14} />
            Rename
          </button>
          <button
            type="button"
            className="picker-item menu-item"
            role="menuitem"
            onClick={() => {
              close();
              onMove(null);
            }}
          >
            <Icon d={CLOSE} size={14} />
            Ungroup
          </button>
        </AnchoredPopover>
      )}
    </div>
  );
}

function FoldedMark({ sessions, count = sessions.length }: { sessions: SessionMeta[]; count?: number }) {
  const mark = runsAttention(sessions);
  return (
    <>
      <span className="muted">{count}</span>
      {mark && (
        <span
          className={`dot ${mark === "approval" ? "dot-needs_approval" : "dot-running"}`}
          role="img"
          aria-label={GROUP_MARK[mark]}
          title={GROUP_MARK[mark]}
        />
      )}
    </>
  );
}

interface SidebarReadAction {
  marked: boolean;
  toggle(): void;
}

function SidebarPlacementMenu({
  name,
  placement,
  groups,
  read,
  onPlace,
}: {
  name: string;
  placement: Placement;
  groups: string[];
  read?: SidebarReadAction;
  onPlace(update: Placement): void;
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<"actions" | "groups" | "new" | null>(null);
  const [draft, setDraft] = useState("");
  const apply = (update: Placement) => {
    setMenu(null);
    onPlace(update);
  };
  const label = `Actions for ${name}`;
  return (
    <>
      <button
        type="button"
        ref={anchor}
        className="btn-icon row-more"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={!!menu}
        onClick={() => setMenu(menu ? null : "actions")}
      >
        <Icon d={MORE} size={16} />
      </button>
      {menu && (
        <AnchoredPopover key={menu} anchor={anchor} label={label} variant="sidebar-placement-menu" onClose={() => setMenu(null)}>
          {menu === "actions" ? (
            <div className="choice-menu" role="menu" aria-label={label}>
              {read && (
                <button
                  type="button"
                  className="picker-item menu-item"
                  role="menuitem"
                  onClick={() => {
                    read.toggle();
                    setMenu(null);
                  }}
                >
                  <Icon d={read.marked ? CHECK : "M4 6h16v12H4ZM4 6l8 6 8-6"} size={14} />
                  {read.marked ? "Mark as read" : "Mark as unread"}
                </button>
              )}
              <button type="button" className="picker-item menu-item" role="menuitem" onClick={() => apply({ pinned: !placement.pinned })}>
                <Icon d={PIN} size={14} />
                {placement.pinned ? "Unpin" : "Pin"}
              </button>
              <button type="button" className="picker-item menu-item" role="menuitem" onClick={() => setMenu("groups")}>
                <Icon d={FOLDER} size={14} />
                Move to group…
              </button>
              {placement.group && (
                <button type="button" className="picker-item menu-item" role="menuitem" onClick={() => apply({ group: null })}>
                  <Icon d={CLOSE} size={14} />
                  Remove from group
                </button>
              )}
            </div>
          ) : menu === "groups" ? (
            <div className="choice-menu" role="menu" aria-label="Move to group">
              {groups
                .filter((group) => group !== placement.group)
                .map((group) => (
                  <button type="button" key={group} className="picker-item menu-item" role="menuitem" onClick={() => apply({ group })}>
                    <Icon d={FOLDER} size={14} />
                    <span className="menu-label">{group}</span>
                  </button>
                ))}
              <button
                type="button"
                className="picker-item menu-item"
                role="menuitem"
                onClick={() => {
                  setDraft("");
                  setMenu("new");
                }}
              >
                <Icon d={FOLDER_PLUS} size={14} />
                New group…
              </button>
            </div>
          ) : (
            <form
              className="row-menu-form"
              onSubmit={(e) => {
                e.preventDefault();
                const group = cleanGroupName(draft);
                if (group) apply({ group });
              }}
            >
              <input
                className="field"
                autoFocus
                aria-label="Group name"
                placeholder="Group name"
                maxLength={GROUP_NAME_MAX}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
            </form>
          )}
        </AnchoredPopover>
      )}
    </>
  );
}

function NewSessionButton({ state, actions, mark }: { state: State; actions: Actions; mark?: "approval" | "working" | null }) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState(false);
  const close = () => setMenu(false);
  const active = state.route.page === "new";
  useEffect(() => setMenu(false), [state.route]);
  return (
    <div className={`sidebar-create ${active ? "active" : ""}`}>
      <button type="button" className={`nav-row ${active ? "active" : ""}`} onClick={() => actions.go({ page: "new" })}>
        <Icon d={PLUS} />
        New session
      </button>
      <button
        type="button"
        ref={anchor}
        className="btn-icon"
        aria-label="New conversation options"
        title="New conversation options"
        aria-haspopup="dialog"
        aria-expanded={menu}
        onClick={() => setMenu(!menu)}
      >
        <Icon d={CHEVRON_DOWN} size={14} />
        {!menu && state.route.page !== "archivedSessions" && mark && (
          <span className={`dot ${mark === "approval" ? "dot-needs_approval" : "dot-running"}`} role="img" aria-label={GROUP_MARK[mark]} />
        )}
      </button>
      {menu && (
        <AnchoredPopover anchor={anchor} label="New conversation options" variant="conversation-options" onClose={close}>
          <div className="choice-menu" role="menu" aria-label="New conversation">
            <button
              type="button"
              className="picker-item menu-item"
              role="menuitem"
              onClick={() => {
                close();
                actions.go({ page: "agentEdit", id: "new" });
              }}
            >
              <Icon d={PLUS} size={14} />
              New mate
            </button>
            <button
              type="button"
              className="picker-item menu-item"
              role="menuitem"
              onClick={() => {
                close();
                actions.go({ page: "agents" });
              }}
            >
              <Icon d={AT} size={14} />
              Manage mates
            </button>
            <button
              type="button"
              className="picker-item menu-item"
              role="menuitem"
              onClick={() => {
                close();
                actions.go({ page: "archivedSessions" });
              }}
            >
              <Icon d={ARCHIVE} size={14} />
              Archived sessions
            </button>
          </div>
        </AnchoredPopover>
      )}
    </div>
  );
}

function sessionTrees(sessions: SessionMeta[], row: (session: SessionMeta) => ReactNode, all?: Record<string, SessionMeta>) {
  const byId = new Map(sessions.map((session) => [session.id, session]));
  const handoverSources = new Map<string, string>();
  for (const session of Object.values(all ?? {})) {
    if (session.handoffKey) handoverSources.set(session.handoffKey, session.id);
  }
  const parentOf = (session: SessionMeta) => session.parent ?? (session.handoffFrom ? handoverSources.get(session.handoffFrom) : undefined);
  const manualParents = new Map<string, string>();
  const inferredParents = new Map<string, string>();
  for (const session of sessions) {
    const followsParent = !!all && !session.archived && !session.pinned && !session.group;
    let parentId = parentOf(session);
    let manual = !!session.parent;
    if (followsParent) {
      const seen = new Set([session.id]);
      while (parentId && !byId.has(parentId) && all[parentId]?.archived && !seen.has(parentId)) {
        seen.add(parentId);
        const skipped = all[parentId];
        manual &&= !!skipped.parent;
        parentId = parentOf(skipped);
      }
    }
    const parent = parentId ? byId.get(parentId) : undefined;
    if (
      !parent ||
      parent.id === session.id ||
      !!parent.archived !== !!session.archived ||
      (!(followsParent && parent.pinned) && (!!parent.pinned !== !!session.pinned || (parent.group ?? "") !== (session.group ?? "")))
    )
      continue;
    const candidates = manual ? manualParents : inferredParents;
    candidates.set(session.id, parent.id);
  }

  const parents = new Map<string, string>();
  for (const [child, parent] of [...manualParents, ...inferredParents]) {
    let ancestor: string | undefined = parent;
    while (ancestor && ancestor !== child) ancestor = parents.get(ancestor);
    if (ancestor !== child) parents.set(child, parent);
  }
  const children = new Map<string, SessionMeta[]>();
  for (const session of sessions) {
    const parent = parents.get(session.id);
    if (!parent) continue;
    const siblings = children.get(parent) ?? [];
    siblings.push(session);
    children.set(parent, siblings);
  }
  const tree = (session: SessionMeta): ReactNode => {
    const subsessions = children.get(session.id);
    return subsessions?.length ? (
      <Fragment key={session.id}>
        {row(session)}
        <div
          className="session-children"
          role="group"
          aria-label={subsessions.every((child) => child.kind === "design") ? `Designs for ${session.title}` : `Linked sessions for ${session.title}`}
        >
          {subsessions.map(tree)}
        </div>
      </Fragment>
    ) : (
      row(session)
    );
  };
  const roots = (section: SessionMeta[]) => section.filter((session) => !parents.has(session.id));
  const members = (section: SessionMeta[]): SessionMeta[] => section.flatMap((session) => [session, ...members(children.get(session.id) ?? [])]);
  return { roots, tree, members };
}

function Sidebar({
  state,
  seen,
  actions,
  sessions: all,
  layout,
  open,
  hidden,
  nativeMenu,
  dragRef,
  onImport,
  onNavigate,
  collapseControl,
}: {
  state: State;
  seen: ReturnType<typeof useSeen>;
  actions: Actions;
  sessions: SessionMeta[];
  layout: ReturnType<typeof sidebarLayout>;
  open: boolean;
  hidden: boolean;
  nativeMenu: boolean;
  dragRef: RefObject<string | null>;
  onImport(): void;
  onNavigate(): void;
  collapseControl: ReactNode;
}) {
  const { pinned, ungrouped: active, groups, archived } = layout;
  const { placements, place } = useSidebarPlacement();
  const agentKey = (a: Agent) => `agent:${a.id}`;
  const sidebarKeys = state.agents.map(agentKey);
  const extraGroups = new Map<string, string[]>();
  const extraPinned: string[] = [];
  for (const key of sidebarKeys) {
    const placement = placements[key];
    if (placement?.pinned) extraPinned.push(key);
    else if (placement?.group) {
      const members = extraGroups.get(placement.group) ?? [];
      members.push(key);
      extraGroups.set(placement.group, members);
    }
  }
  const groupsByName = new Map(groups.map((group) => [group.name, group.sessions]));
  const shownGroups = [...new Set([...groupsByName.keys(), ...extraGroups.keys()])].sort(
    (a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }) || (a < b ? -1 : 1),
  );
  const groupNames = [
    ...new Set([
      ...all.flatMap((s) => (s.group && !s.archived ? [s.group] : [])),
      ...sidebarKeys.map((key) => placements[key]?.group).filter((group): group is string => !!group),
    ]),
  ].sort((a, b) => a.localeCompare(b));
  const unplaced = (key: string) => !placements[key]?.pinned && !placements[key]?.group;
  const agents = state.agents.filter((a) => unplaced(agentKey(a)));
  const [collapsed, toggleGroup] = useCollapsedGroups();
  const [folded, toggleSection] = useCollapsedGroups(SECTIONS_KEY);
  const { route } = state;
  const sessionList = useRef<HTMLDivElement>(null);
  const { above: unreadAbove, below: unreadBelow, jump: jumpToUnread } = useOffscreenUnread(sessionList);
  const narrow = useMedia(NARROW);
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const endDrag = () => {
    dragRef.current = null;
    setDragId(null);
    setOver(null);
  };
  const rowDrag = (id: string): RowDrag => ({
    dragging: dragId === id,
    start: (sid) => {
      dragRef.current = sid;
      setTimeout(() => dragRef.current === sid && setDragId(sid), 0);
    },
    end: endDrag,
  });
  const dropZone = (key: string, target: DropTarget) => ({
    className: `drop-zone ${over === key ? "drop-over" : ""}`,
    onDragOver: (e: ReactDragEvent<HTMLDivElement>) => {
      if (!dragHasSession(e.dataTransfer)) return;
      const s = dragRef.current ? state.sessions[dragRef.current] : undefined;
      if (!s || !dropUpdate(s, target)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (over !== key) setOver(key);
    },
    onDragLeave: (e: ReactDragEvent<HTMLDivElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o === key ? null : o));
    },
    onDrop: (e: ReactDragEvent<HTMLDivElement>) => {
      const id = e.dataTransfer.getData(SESSION_DRAG_TYPE);
      const s = state.sessions[id];
      const update = s && dropUpdate(s, target);
      endDrag();
      if (!update) return;
      e.preventDefault();
      actions.place(id, update);
    },
  });
  const overGroup = over?.startsWith("group:") ? over.slice(6) : null;
  useEffect(() => {
    if (overGroup === null || !collapsed.has(overGroup)) return;
    const t = setTimeout(() => toggleGroup(overGroup), SPRING_OPEN_MS);
    return () => clearTimeout(t);
  }, [overGroup, collapsed]);
  const dragged = dragId ? state.sessions[dragId] : undefined;
  const runs = Object.values(state.sessions).filter(hiddenFromSidebar);
  const runsMark = runsAttention(runs);
  const approvals = approvalCount(state.sessions, state.agents);
  const archivedMark = runsAttention(archived);
  const inRun = route.page === "session" && !!state.sessions[route.id]?.automation;
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    if (open) nav.current?.querySelector<HTMLElement>(".nav-row")?.focus();
  }, [open]);
  const row = (s: SessionMeta) => (
    <SessionRow
      key={s.id}
      state={state}
      actions={actions}
      session={s}
      groups={groupNames}
      active={(route.page === "session" || route.page === "review") && route.id === s.id}
      seenAt={seen.seenAt(s.id)}
      unread={seen.isUnread(s.id)}
      onUnread={() => seen.markUnread(s.id)}
      onRead={() => seen.markRead(s.id)}
      drag={narrow ? undefined : rowDrag(s.id)}
    />
  );
  const placementMenu = (key: string, name: string, read?: SidebarReadAction) => (
    <SidebarPlacementMenu name={name} placement={placements[key] ?? {}} groups={groupNames} read={read} onPlace={(update) => place([key], update)} />
  );
  const agentRow = (a: Agent) => (
    <AgentRow
      key={agentKey(a)}
      route={route}
      state={state}
      actions={actions}
      agent={a}
      active={(route.page === "agent" && route.id === a.id) || (route.page === "session" && (route.id === a.chat || !!a.previous?.includes(route.id)))}
      seen={seen}
      menu={(read) => placementMenu(agentKey(a), a.name, read)}
    />
  );
  const extraRows = new Map(state.agents.map((agent) => [agentKey(agent), agentRow(agent)]));
  const extraSessions = new Map(state.agents.map((agent) => [agentKey(agent), conversationOf(agent, state.sessions)]));
  const placedChats = (keys: string[]) =>
    keys.flatMap((key) => {
      const chat = extraSessions.get(key);
      return chat ? [chat] : [];
    });
  const { roots, tree, members } = sessionTrees([...pinned, ...active, ...groups.flatMap((group) => group.sessions)], row, state.sessions);
  const pinnedRoots = roots(pinned);
  const activeRoots = roots(active);
  const pinnedMembers = members(pinnedRoots);
  const ungroupSlot = activeRoots.length === 0 && !!dragged && !!dropUpdate(dragged, { kind: "ungrouped" });
  return (
    <nav ref={nav} id="sidebar" className="sidebar" aria-label="Sessions" hidden={hidden}>
      <div className="titlebar-drag" data-tauri-drag-region="" aria-hidden="true" />
      <div className="sidebar-heading">
        <span className="brand">Crew</span>
        <span className="spacer" />
        {collapseControl}
      </div>
      <div className="sidebar-top">
        <button
          type="button"
          className="command-button"
          onClick={onNavigate}
          aria-label="Go to session or page"
          aria-keyshortcuts={/Mac|iPhone|iPad/.test(navigator.platform) ? "Meta+K" : "Control+K"}
        >
          <Icon d={SEARCH} size={14} />
          <span className="command-text">Search or jump to</span>
          <kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K"}</kbd>
        </button>
        <NewSessionButton state={state} actions={actions} mark={archivedMark} />
        {(approvals > 0 || route.page === "approvals") && (
          <button
            type="button"
            className={`nav-row nav-approvals ${route.page === "approvals" ? "active" : ""}`}
            aria-current={route.page === "approvals" ? "page" : undefined}
            onClick={() => actions.go({ page: "approvals" })}
          >
            <Icon d={APPROVE} />
            Approvals
            {approvals > 0 && (
              <span className="nav-count" aria-label={`${approvals} waiting for you`}>
                {approvals}
              </span>
            )}
          </button>
        )}
        <button
          type="button"
          className={`nav-row ${route.page === "automations" || route.page === "automation" || inRun ? "active" : ""}`}
          onClick={() => actions.go({ page: "automations" })}
        >
          <Icon d={CLOCK} />
          Automations
          {runsMark && (
            <span
              className={`dot ${runsMark === "approval" ? "dot-needs_approval" : "dot-running"}`}
              role="img"
              aria-label={RUNS_MARK[runsMark]}
              title={RUNS_MARK[runsMark]}
            />
          )}
        </button>
        <button type="button" className={`nav-row ${route.page === "connectors" ? "active" : ""}`} onClick={() => actions.go({ page: "connectors" })}>
          <Icon d={PLUG} />
          Connectors
          {Object.values(state.sessions).some((x) => x.needsConnector?.some((c) => !c.outcome)) && (
            <span className="dot dot-needs_approval" role="img" aria-label="A session asks for a connector" title="A session asks for a connector" />
          )}
        </button>
        {!nativeMenu && (
          <>
            <button type="button" className="nav-row" onClick={onImport}>
              <Icon d={IMPORT} />
              Import
            </button>
            <button type="button" className={`nav-row ${route.page === "settings" ? "active" : ""}`} onClick={() => actions.go({ page: "settings" })}>
              <Icon d={GEAR} />
              Settings
            </button>
          </>
        )}
      </div>
      <div className="session-list-frame">
        <div className="session-list" ref={sessionList}>
          {agents.length > 0 && (
            <div className="agent-dms" role="group" aria-label="Mates">
              <SectionToggle label="Mates" open={!folded.has("agents")} onToggle={() => toggleSection("agents")}>
                {folded.has("agents") && <span className="muted">{agents.length}</span>}
              </SectionToggle>
              {!folded.has("agents") && agents.map(agentRow)}
            </div>
          )}
          {(pinned.length > 0 || extraPinned.length > 0) && (
            <div {...dropZone("pinned", { kind: "pinned" })}>
              <SectionToggle label="Pinned" open={!folded.has("pinned")} onToggle={() => toggleSection("pinned")}>
                {folded.has("pinned") && (
                  <FoldedMark sessions={[...pinnedMembers, ...placedChats(extraPinned)]} count={pinnedMembers.length + extraPinned.length} />
                )}
              </SectionToggle>
              {!folded.has("pinned") && (
                <>
                  {pinnedRoots.map(tree)}
                  {extraPinned.map((key) => extraRows.get(key))}
                </>
              )}
            </div>
          )}
          {(activeRoots.length > 0 || ungroupSlot) && (
            <div {...dropZone("ungrouped", { kind: "ungrouped" })}>
              {activeRoots.length > 0 && (
                <SectionToggle label="Sessions" open={!folded.has("sessions")} onToggle={() => toggleSection("sessions")}>
                  {folded.has("sessions") && <FoldedMark sessions={members(activeRoots)} />}
                </SectionToggle>
              )}
              {!folded.has("sessions") && activeRoots.map(tree)}
              {ungroupSlot && <div className="drop-slot">{dragged?.group ? "Drop here to remove from group" : "Drop here to unpin"}</div>}
            </div>
          )}
          {all.length === 0 && <div className="empty">No sessions yet.</div>}
          {shownGroups.map((name) => {
            const sessions = groupsByName.get(name) ?? [];
            const keys = extraGroups.get(name) ?? [];
            const zone = dropZone(`group:${name}`, { kind: "group", name });
            return (
              <div key={name} {...zone} className={`${zone.className} group-zone`}>
                <GroupHead
                  name={name}
                  count={sessions.length + keys.length}
                  open={!collapsed.has(name)}
                  onToggle={() => toggleGroup(name)}
                  mark={runsAttention([...sessions, ...placedChats(keys)])}
                  onMove={(group) => {
                    for (const session of all) if (session.group === name) actions.setGroup(session.id, group);
                    place(
                      Object.keys(placements).filter((key) => placements[key].group === name),
                      { group },
                    );
                  }}
                />
                {!collapsed.has(name) && (
                  <>
                    {roots(sessions).map(tree)}
                    {keys.map((key) => extraRows.get(key))}
                  </>
                )}
              </div>
            );
          })}
        </div>
        {unreadAbove && (
          <button type="button" className="unread-pill unread-pill-top" onClick={() => jumpToUnread("above")}>
            <Icon d={ARROW_UP} size={12} />
            Unread
          </button>
        )}
        {unreadBelow && (
          <button type="button" className="unread-pill unread-pill-bottom" onClick={() => jumpToUnread("below")}>
            <Icon d={ARROW_DOWN} size={12} />
            Unread
          </button>
        )}
      </div>
    </nav>
  );
}

function SidebarRail({
  state,
  actions,
  seen,
  layout,
  nativeMenu,
  onImport,
  expand,
}: {
  state: State;
  actions: Actions;
  seen: ReturnType<typeof useSeen>;
  layout: ReturnType<typeof sidebarLayout>;
  nativeMenu: boolean;
  onImport(): void;
  expand: ReactNode;
}) {
  const { route } = state;
  const approvals = approvalCount(state.sessions, state.agents);
  const runsMark = runsAttention(Object.values(state.sessions).filter(hiddenFromSidebar));
  const inRun = route.page === "session" && !!state.sessions[route.id]?.automation;
  const asksConnector = Object.values(state.sessions).some((x) => x.needsConnector?.some((c) => !c.outcome));
  const listed = [...layout.pinned, ...layout.ungrouped, ...layout.groups.flatMap((g) => g.sessions)];
  const ids = new Set(listed.map((s) => s.id));
  const sessions = listed.filter((s) => !s.parent || !ids.has(s.parent));
  const place = (label: string, icon: string, page: Route, active: boolean, mark?: ReactNode) => (
    <button
      type="button"
      className={`rail-item ${active ? "active" : ""}`}
      aria-label={label}
      title={label}
      aria-current={active ? "page" : undefined}
      onClick={() => actions.go(page)}
    >
      <Icon d={icon} size={17} />
      {mark}
    </button>
  );
  const dot = (kind: "approval" | "working") => (
    <span className={`dot rail-dot ${kind === "approval" ? "dot-needs_approval" : "dot-running"}`} aria-hidden="true" />
  );
  return (
    <nav className="sidebar-rail" aria-label="Sessions, folded">
      <div className="titlebar-drag" data-tauri-drag-region="" aria-hidden="true" />
      {expand}
      <div className="rail-places">
        {place("New session", PLUS, { page: "new" }, route.page === "new")}
        {(approvals > 0 || route.page === "approvals") &&
          place(
            approvals > 0 ? `Approvals · ${approvals} waiting for you` : "Approvals",
            APPROVE,
            { page: "approvals" },
            route.page === "approvals",
            approvals > 0 ? (
              <span className="rail-count" aria-hidden="true">
                {approvals}
              </span>
            ) : undefined,
          )}
        {place(
          runsMark ? `Automations · ${RUNS_MARK[runsMark]}` : "Automations",
          CLOCK,
          { page: "automations" },
          route.page === "automations" || route.page === "automation" || inRun,
          runsMark ? dot(runsMark) : undefined,
        )}
        {place(
          asksConnector ? "Connectors · A session asks for a connector" : "Connectors",
          PLUG,
          { page: "connectors" },
          route.page === "connectors",
          asksConnector ? dot("approval") : undefined,
        )}
        {!nativeMenu && (
          <>
            <button type="button" className="rail-item" aria-label="Import" title="Import" onClick={onImport}>
              <Icon d={IMPORT} size={17} />
            </button>
            {place("Settings", GEAR, { page: "settings" }, route.page === "settings")}
          </>
        )}
      </div>
      <div className="rail-list">
        {state.agents.length > 0 && (
          <div className="rail-group" role="group" aria-label="Mates">
            {state.agents.map((agent) => {
              const { chat, asks, mark, detail } = agentRowInfo(state, agent, seen);
              const active =
                (route.page === "agent" && route.id === agent.id) ||
                (route.page === "session" && (route.id === agent.chat || !!agent.previous?.includes(route.id)));
              return (
                <button
                  type="button"
                  key={agent.id}
                  className={`rail-item rail-face ${active ? "active" : ""} ${mark === "offline" ? "offline" : ""}`}
                  aria-label={`${agent.name} · ${asks ? "Asks you for something" : ROW_LABEL[mark]}`}
                  title={[agent.name, detail].filter(Boolean).join(" · ")}
                  aria-current={active ? "page" : undefined}
                  onClick={() => {
                    if (chat) seen.markRead(chat.id);
                    actions.go({ page: "agent", id: agent.id });
                  }}
                >
                  <span className="row-engine row-agent-face">
                    <AgentAvatar agent={agent} size="sm" busy={mark === "working"} />
                    <RowMark state={mark} />
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {sessions.length > 0 && (
          <div className="rail-group" role="group" aria-label="Sessions">
            {sessions.map((s) => {
              const host = hostOf(s);
              const mark = rowState(s, seen.seenAt(s.id), host === "local" || hostOnline(state, host), seen.isUnread(s.id));
              const active = (route.page === "session" || route.page === "review") && route.id === s.id;
              const label = `${s.title} · ${ROW_LABEL[mark]}`;
              return (
                <button
                  type="button"
                  key={s.id}
                  className={`rail-item ${active ? "active" : ""} ${mark === "offline" ? "offline" : ""}`}
                  aria-label={label}
                  title={label}
                  aria-current={active ? "page" : undefined}
                  onClick={() => {
                    seen.markRead(s.id);
                    actions.go({ page: "session", id: s.id });
                  }}
                >
                  <span className="row-engine">
                    <EngineIcon engine={s.engine} size={16} />
                    <RowMark state={mark} />
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </nav>
  );
}

function HostStatusChip({ state, actions, id }: { state: State; actions: Actions; id: string }) {
  const stats = state.host[id];
  const status = hostState(state, id);
  const name = hostName(state, id);
  const hasStats = (status === "ok" || status === "busy") && stats && stats.memTotal > 0;
  const summary = hasStats ? `${pct(stats.cpu)} · ${pct((stats.memUsed / stats.memTotal) * 100)}` : HOST_STATE_LABEL[status];
  const detail = hasStats ? `${HOST_STATE_LABEL[status]} · CPU ${pct(stats.cpu)} · Memory ${pct((stats.memUsed / stats.memTotal) * 100)}` : summary;
  return (
    <button
      type="button"
      className="btn-quiet usage-chip host-status-chip"
      onClick={() => actions.go({ page: "hosts", host: id })}
      title={detail}
      aria-label={`${name} status · ${detail}`}
    >
      <span className={`dot host-dot-${status}`} aria-hidden="true" />
      <span className="host-name">{name}</span>
      {id !== "local" && <Cloud size={12} />}
      <span className="host-stat">{summary}</span>
    </button>
  );
}

const hostPressure = (h: Host) => (h.pressure !== undefined ? !!h.pressure : h.load > h.cores || h.memUsed / h.memTotal > 0.9);

export function effortFor(model: ModelInfo | undefined, wanted: string): string {
  if (!model) return wanted;
  if (model.efforts.includes(wanted)) return wanted;
  return model.defaultEffort ?? model.efforts[0] ?? wanted;
}

export function PermissionPicker({ engine, value, onChange }: { engine: Engine; value: Permission; onChange(p: Permission): void }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const current = PERMISSIONS.find((p) => p.id === value) ?? PERMISSIONS[0];
  return (
    <div className="picker">
      <button
        type="button"
        ref={anchor}
        className={`btn-quiet permission ${value === "full" ? "permission-full" : ""}`}
        aria-haspopup="true"
        aria-expanded={open}
        title={current[engine]}
        onClick={() => setOpen(!open)}
      >
        <span>{current.label}</span>
        <span className="muted">
          <Icon d={CHEVRON_DOWN} size={12} />
        </span>
      </button>
      {open && (
        <AnchoredPopover anchor={anchor} label="Permissions" onClose={() => setOpen(false)}>
          <div className="popover-heading">
            <strong>Permissions</strong>
          </div>
          <div className="permission-menu choice-menu" role="menu">
            {PERMISSIONS.map((p) => (
              <button
                type="button"
                key={p.id}
                role="menuitemradio"
                aria-checked={p.id === value}
                className={`picker-item permission-item ${p.id === value ? "active" : ""}`}
                onClick={() => {
                  onChange(p.id);
                  setOpen(false);
                }}
              >
                <span className="permission-label">{p.label}</span>
                <span className="muted small">{p[engine]}</span>
                {p.id === value && <Icon d={CHECK} size={13} />}
              </button>
            ))}
          </div>
        </AnchoredPopover>
      )}
    </div>
  );
}

const EFFORT_DESCRIPTIONS: Record<string, string> = {
  minimal: "Responds quickly with little planning",
  low: "Suited to small edits and quick questions",
  medium: "Balanced for everyday tasks",
  high: "Thinks longer about tricky changes",
  xhigh: "More reasoning for complex tasks",
  max: "Deep reasoning for the hardest work",
  ultra: "The most reasoning this model offers",
};

export function EffortPicker({ models, value, onChange }: { models: Models; value: Choice; onChange(effort: string): void }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const efforts = models[value.engine]?.find((m) => m.id === value.model)?.efforts ?? [];
  if (efforts.length === 0) return null;
  return (
    <div className="picker">
      <button
        type="button"
        ref={anchor}
        className="btn-quiet"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`Effort ${capitalize(value.effort)}`}
        onClick={() => setOpen(!open)}
      >
        <span>{capitalize(value.effort)}</span>
        <span className="muted">
          <Icon d={CHEVRON_DOWN} size={12} />
        </span>
      </button>
      {open && (
        <AnchoredPopover anchor={anchor} label="Effort" onClose={() => setOpen(false)}>
          <div className="popover-heading">
            <strong>Effort</strong>
          </div>
          <div className="effort-menu choice-menu" role="menu" aria-label="Effort">
            {efforts.map((e) => (
              <button
                type="button"
                key={e}
                role="menuitemradio"
                aria-checked={e === value.effort}
                className={`picker-item ${e === value.effort ? "active" : ""}`}
                onClick={() => {
                  onChange(e);
                  setOpen(false);
                }}
              >
                <span>{capitalize(e)}</span>
                {EFFORT_DESCRIPTIONS[e] && <small className="muted">{EFFORT_DESCRIPTIONS[e]}</small>}
                {e === value.effort && <Icon d={CHECK} size={13} />}
              </button>
            ))}
          </div>
        </AnchoredPopover>
      )}
    </div>
  );
}

export function AccountPicker({
  state,
  host,
  engine,
  account,
  engines,
  onPick,
  onManage,
}: {
  state: State;
  host: string;
  engine: Engine;
  account: string;
  engines?: Engine[];
  onPick?(engine: Engine, account: string): void;
  onManage(): void;
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const accounts = accountsOn(state, host);
  const name = accountName(accounts, engine, account);
  const states = state.engines[host];
  const login = (e: Engine, id: string) => (id === DEFAULT_ACCOUNT ? states?.[e] : states?.accounts?.[id]);
  const current = login(engine, account);
  return (
    <div className="picker account-picker">
      <button
        type="button"
        ref={anchor}
        className="btn-quiet account-trigger"
        aria-label={`Account: ${ENGINE_NAME[engine]}, ${name}`}
        title={`${ENGINE_NAME[engine]} · ${name}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className="account-avatar" aria-hidden="true">
          {name
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map((word) => word[0]?.toUpperCase())
            .join("")}
        </span>
        <span className="account-trigger-name">
          {ENGINE_NAME[engine]} · {name}
        </span>
        <Icon d={CHEVRON_DOWN} size={12} />
      </button>
      {open && (
        <AnchoredPopover anchor={anchor} label="Engine account identity" onClose={() => setOpen(false)}>
          <div className="popover-heading">
            <strong>{onPick ? "Choose an account" : "This session runs as"}</strong>
            <button type="button" className="btn-icon" aria-label="Close account picker" onClick={() => setOpen(false)}>
              ×
            </button>
          </div>
          {onPick ? (
            <div role="menu" aria-label="Engine accounts">
              {(engines ?? pickerEngines(modelsOn(state, host), engine)).flatMap((e) =>
                accountChoices(accounts, e).map((a) => (
                  <button
                    type="button"
                    key={`${e}:${a.id}`}
                    className="btn-quiet account-option"
                    role="menuitemradio"
                    aria-checked={e === engine && a.id === account}
                    disabled={!modelsOn(state, host)[e]?.length}
                    onClick={() => {
                      onPick(e, a.id);
                      setOpen(false);
                    }}
                  >
                    <span>
                      <strong>
                        {ENGINE_NAME[e]} · {a.name}
                      </strong>
                      <small>{login(e, a.id)?.account || (login(e, a.id) ? stateText(login(e, a.id)!) : "Checking login…")}</small>
                    </span>
                    {e === engine && a.id === account && <span aria-hidden="true">✓</span>}
                  </button>
                )),
              )}
            </div>
          ) : (
            <div className="account-detail">
              <strong>
                {ENGINE_NAME[engine]} · {name}
              </strong>
              <p className="muted">{current?.account || (current ? stateText(current) : "Login status unavailable")}</p>
              <span className="account-host-badge">{hostName(state, host)}</span>
            </div>
          )}
          <div className="popover-footer">
            <span className="muted small">{onPick ? hostName(state, host) : "Fixed for this session"}</span>
            <button
              type="button"
              className="btn-text"
              onClick={() => {
                setOpen(false);
                onManage();
              }}
            >
              {onPick ? "Manage accounts →" : "New session →"}
            </button>
          </div>
        </AnchoredPopover>
      )}
    </div>
  );
}

const STANDARD_SPEED = { id: "default", name: "Standard", description: "Default speed" };

function SpeedOptions({
  options,
  selected,
  onChange,
  onBack,
  nextTurn,
}: {
  options: NonNullable<ModelInfo["serviceTiers"]>;
  selected: string;
  onChange(value: string): void;
  onBack(): void;
  nextTurn?: boolean;
}) {
  return (
    <>
      <div className="popover-heading speed-heading">
        <button type="button" className="btn-icon" aria-label="Back to models" onClick={onBack}>
          <Icon d="M15 18l-6-6 6-6" />
        </button>
        <strong>Codex speed</strong>
      </div>
      {nextTurn && <p className="muted small speed-note">Applies to the next turn.</p>}
      <div className="effort-menu choice-menu" role="menu" aria-label="Codex speed">
        {options.map((tier) => (
          <button
            type="button"
            key={tier.id}
            className="picker-item"
            role="menuitemradio"
            autoFocus={tier.id === selected}
            aria-checked={tier.id === selected}
            onClick={() => onChange(tier.id)}
          >
            <span>{tier.name}</span>
            {tier.description && <small className="muted">{tier.description}</small>}
            {tier.id === selected && <Icon d={CHECK} size={13} />}
          </button>
        ))}
      </div>
    </>
  );
}

export function ModelPicker(props: {
  models: Models;
  value: Choice;
  engines: Engine[];
  onChange(next: Choice): void;
  speed?: { value: string; onChange(value: string): void; nextTurn?: boolean };
  handoff?: { blocked: boolean; onConfirm(next: Choice): void };
  accounts?: Partial<Record<Engine, string>>;
}) {
  const { models, value, engines, onChange, handoff } = props;
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const speedTrigger = useRef<HTMLButtonElement>(null);
  const [showSpeed, setShowSpeed] = useState(false);
  const [confirm, setConfirm] = useState<Choice | null>(null);
  const [expanded, setExpanded] = useState<Engine[]>([]);
  const [providersExpanded, setProvidersExpanded] = useState<string[]>([]);
  const [filter, setFilter] = useState("");
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const filtering = words.length > 0;
  const ordered = [value.engine, ...engines.filter((e) => e !== value.engine)];
  const catalog = ordered.map((engine) => ({
    engine,
    models: modelsForAccount(models[engine] ?? [], props.accounts?.[engine], engine === value.engine ? value.model : undefined),
  }));
  const filterable = catalog.reduce((n, entry) => n + entry.models.length, 0) > 12;
  const matches = filtering
    ? catalog.flatMap(({ engine, models: list }) => {
        const found = list.filter((m) => {
          const names = `${ENGINE_NAME[engine]} ${m.name} ${m.id} ${modelLabel(m, true)}`.toLowerCase();
          return words.every((word) => names.includes(word));
        });
        return found.length ? [{ engine, models: found }] : [];
      })
    : catalog;
  const popover = useRef<HTMLDivElement>(null);
  const selectedRow = useRef<HTMLButtonElement>(null);
  const current = models[value.engine]?.find((m) => m.id === value.model);
  const label = modelName(models, value.engine, value.model);
  const currentProvider = value.engine === "opencode" ? modelProvider({ id: value.model }) : "";
  const speedOptions =
    value.engine === "codex" && props.speed && current?.serviceTiers?.length
      ? [STANDARD_SPEED, ...current.serviceTiers.filter((tier) => tier.id !== STANDARD_SPEED.id)]
      : [];
  const selectedSpeed = speedOptions.find((tier) => tier.id === props.speed?.value) ?? STANDARD_SPEED;
  const speedOpen = showSpeed && speedOptions.length > 0;
  useLayoutEffect(() => {
    if (!open || speedOpen) return;
    if (confirm) popover.current?.scrollTo({ top: 0 });
    else selectedRow.current?.scrollIntoView({ block: "nearest" });
  }, [open, speedOpen, confirm]);
  const backToModel = () => {
    setShowSpeed(false);
    requestAnimationFrame(() => speedTrigger.current?.focus({ preventScroll: true }));
  };
  const close = () => {
    setShowSpeed(false);
    setOpen(false);
    setConfirm(null);
    setExpanded([]);
    setProvidersExpanded([]);
    setFilter("");
  };
  return (
    <div className="picker">
      <button
        type="button"
        ref={anchor}
        className="btn-quiet model-trigger"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`Model ${label}`}
        title={label}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <span className="model-provider" aria-hidden="true">
          <EngineIcon engine={value.engine} size={14} />
        </span>
        <span className="model-trigger-label">{label}</span>
        <span className="muted">
          <Icon d={CHEVRON_DOWN} size={12} />
        </span>
      </button>
      {open && (
        <AnchoredPopover
          anchor={anchor}
          label={speedOpen ? "Codex speed" : "Model"}
          variant={speedOpen ? "speed-panel" : "model-panel"}
          onClose={close}
          onEscape={speedOpen ? backToModel : undefined}
        >
          {speedOpen ? (
            <SpeedOptions
              options={speedOptions}
              selected={selectedSpeed.id}
              nextTurn={props.speed?.nextTurn}
              onBack={backToModel}
              onChange={(tier) => {
                props.speed?.onChange(tier);
                backToModel();
              }}
            />
          ) : (
            <>
              <div className="popover-heading">
                <strong>Model</strong>
                {speedOptions.length > 0 && (
                  <button
                    type="button"
                    ref={speedTrigger}
                    className="btn-quiet speed-trigger"
                    aria-label={`Speed ${selectedSpeed.name}`}
                    onClick={() => setShowSpeed(true)}
                  >
                    <Icon d="m13 2-9 12h7l-1 8 10-12h-7l1-8Z" size={14} />
                    {selectedSpeed.name}
                    <Icon d={CHEVRON_RIGHT} size={12} />
                  </button>
                )}
              </div>
              {filterable && !confirm && (
                <input
                  className="picker-filter"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder="Filter by model or provider"
                  aria-label="Filter models"
                  spellCheck={false}
                />
              )}
              <div className="model-popover" ref={popover}>
                {confirm && handoff && (
                  <div className="handoff-confirm" role="group" aria-label="Confirm hand-off">
                    <div>
                      <strong>Hand off to {ENGINE_NAME[confirm.engine]}</strong>: starts a new session in this folder with a summary of this one.
                    </div>
                    <div className="muted small">
                      {modelName(models, confirm.engine, confirm.model)} · {capitalize(confirm.effort)}
                    </div>
                    <div className="row">
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={handoff.blocked}
                        onClick={() => {
                          handoff.onConfirm(confirm);
                          close();
                        }}
                      >
                        Hand off
                      </button>
                      <button type="button" className="btn-text" onClick={() => setConfirm(null)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
                {matches.map(({ engine, models: list }) => {
                  const isHandoff = !!handoff && engine !== value.engine;
                  const disabled = isHandoff && handoff.blocked;
                  const folded = !filtering && engine !== value.engine && !expanded.includes(engine);
                  return (
                    <div key={engine} className="picker-group">
                      {folded ? (
                        <button type="button" className="btn-text picker-fold" aria-expanded={false} onClick={() => setExpanded([...expanded, engine])}>
                          <span>
                            {`${ENGINE_NAME[engine]} · ${list.length} ${list.length === 1 ? "model" : "models"}`}
                            {handoff ? " · switching hands off" : ""}
                          </span>
                          <span className="muted">
                            <Icon d={CHEVRON_RIGHT} size={12} />
                          </span>
                        </button>
                      ) : (
                        <>
                          <div className="picker-head">
                            <span>{ENGINE_NAME[engine]}</span>
                          </div>
                          {isHandoff && (
                            <div className="picker-note">{disabled ? "Stop the running turn to hand off." : "Picking one hands off to a new session."}</div>
                          )}
                          {list.length === 0 && <div className="picker-empty">Not available</div>}
                          {modelGroups(engine, list).map((group) => {
                            const providerFolded = engine === "opencode" && !filtering && group.id !== currentProvider && !providersExpanded.includes(group.id);
                            if (providerFolded) {
                              return (
                                <button
                                  type="button"
                                  key={group.id}
                                  className="btn-text picker-fold provider-fold"
                                  aria-expanded={false}
                                  onClick={() => setProvidersExpanded([...providersExpanded, group.id])}
                                >
                                  <span>
                                    {group.name} · {group.models.length} {group.models.length === 1 ? "model" : "models"}
                                  </span>
                                  <span className="muted">
                                    <Icon d={CHEVRON_RIGHT} size={12} />
                                  </span>
                                </button>
                              );
                            }
                            return (
                              <div key={group.id} className="model-provider-group">
                                {engine === "opencode" && (
                                  <div className="picker-head model-provider-head">
                                    <span>{group.name}</span>
                                    <span>{group.models.length}</span>
                                  </div>
                                )}
                                {group.models.map((m) => {
                                  const isCurrent = engine === value.engine && m.id === value.model;
                                  return (
                                    <button
                                      type="button"
                                      key={m.id}
                                      ref={isCurrent ? selectedRow : undefined}
                                      className={`picker-item picker-model ${isCurrent ? "active" : ""} ${confirm?.engine === engine && confirm.model === m.id ? "active" : ""}`}
                                      disabled={disabled}
                                      aria-current={isCurrent ? "true" : undefined}
                                      onClick={() => {
                                        const next = { engine, model: m.id, effort: effortFor(m, value.effort) };
                                        if (isHandoff) {
                                          setConfirm(next);
                                          return;
                                        }
                                        onChange(next);
                                        close();
                                      }}
                                    >
                                      <span>{engine === "opencode" ? modelLabel(m) : m.name}</span>
                                      {isCurrent && <Icon d={CHECK} size={13} />}
                                    </button>
                                  );
                                })}
                              </div>
                            );
                          })}
                        </>
                      )}
                    </div>
                  );
                })}
                {filtering && matches.length === 0 && <div className="picker-empty">No models match “{filter}”.</div>}
              </div>
            </>
          )}
        </AnchoredPopover>
      )}
    </div>
  );
}

interface PendingFile {
  key: string;
  name: string;
  size: number;
  file?: File;
  preview?: string;
  state: "uploading" | "ready" | "error";
  error?: string;
}

type Upload = { target: string; promise: Promise<Attachment> };
type ComposerDraft = {
  text: string;
  quotes: (Quote & { key: string })[];
  snippets: (Snippet & { key: string })[];
  files: PendingFile[];
  uploads: Map<string, Upload>;
};

export function Composer(props: {
  placeholder: string;
  rows: number;
  large?: boolean;
  busy?: boolean;
  queueing?: string;
  onEditLastQueued?(): boolean;
  keepText?: boolean;
  appendFor?: string;
  draft?: string;
  target: UploadTarget;
  upload?(file: File, target: UploadTarget): Promise<Attachment>;
  transcribe?(audio: Blob, target: UploadTarget): Promise<string>;
  voiceReady?(target: UploadTarget): Promise<boolean>;
  maxLength?: number;
  onSubmit(text: string, attachments: Attachment[]): void | boolean | Promise<void | boolean>;
  voice?: { scope: string; cue: { n: number; cue: Cue } | null; approval: boolean; carry?: boolean };
  settings?: { label: string; model: string; effort: string; full: boolean };
  setupTitle?: string;
  mentions?: Agent[];
  mentionHint?(agent: Agent): string | null;
  skills?: { host: string; cwd: string; load: Actions["listSkills"] };
  onDesign?(): void;
  children: ReactNode;
}) {
  const toolbar = useRef<HTMLDivElement>(null);
  const setup = useRef<HTMLButtonElement>(null);
  const settingsSlot = useRef<HTMLDivElement>(null);
  const settingsOptions = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  useLayoutEffect(() => {
    const row = toolbar.current;
    const slot = settingsSlot.current;
    const options = settingsOptions.current;
    if (!row || !slot || !options) return;
    const measure = () => setCompact(row.clientWidth < 500 || options.getBoundingClientRect().width > slot.clientWidth);
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(row);
    resize.observe(slot);
    resize.observe(options);
    return () => resize.disconnect();
  }, [compact, setupOpen, !!props.settings]);
  const draftKey = props.draft ?? props.appendFor;
  const [kept] = useState(() => draftOf<ComposerDraft>(draftKey));
  const [text, setText] = useState(kept?.text ?? "");
  const [quotes, setQuotes] = useState<(Quote & { key: string })[]>(kept?.quotes ?? []);
  const [focusQuote, setFocusQuote] = useState<string | null>(null);
  useQuoteMarks(quotes);
  const [snippets, setSnippets] = useState<(Snippet & { key: string })[]>(kept?.snippets ?? []);
  const [files, setFiles] = useState<PendingFile[]>(kept?.files ?? []);
  const [sending, setSending] = useState(false);
  const [dragging, setDragging] = useState(false);
  const uploads = useRef(kept?.uploads ?? new Map<string, Upload>());
  const picker = useRef<HTMLInputElement>(null);
  const targetKey = JSON.stringify(props.target);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!props.appendFor) return;
    return onAppend(props.appendFor, (added) => {
      const more = added.quotes ?? [];
      const newKey = () => `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      if (more.length) {
        const cards = more.map((q) => ({ ...q, key: newKey() }));
        setQuotes((q) => [...q, ...cards]);
        if (added.focusQuote) {
          setFocusQuote(cards[cards.length - 1].key);
          return;
        }
      }
      const rows = added.snippets ?? [];
      if (rows.length) setSnippets((list) => [...list, ...rows.map((r) => ({ ...r, key: newKey() }))]);
      const typed = added.text;
      if (typed) setText((t) => (t && !t.endsWith("\n") ? `${t}\n` : t) + typed);
      const back = added.attachments ?? [];
      if (back.length) {
        const list = back.map((a): PendingFile => ({ key: newKey(), name: a.name, size: a.size, state: "ready" }));
        list.forEach((f, i) => uploads.current.set(f.key, { target: targetKey, promise: Promise.resolve(back[i]) }));
        setFiles((cur) => [...cur, ...list]);
      }
      const el = area.current;
      if (!el) return;
      el.focus();
      requestAnimationFrame(() => {
        el.selectionStart = el.selectionEnd = el.value.length;
        el.scrollTop = el.scrollHeight;
      });
    });
  }, [props.appendFor]);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [text]);

  const patch = (key: string, change: Partial<PendingFile>) => setFiles((list) => list.map((f) => (f.key === key ? { ...f, ...change } : f)));

  const settle = (key: string, entry: Upload) =>
    entry.promise.then(
      () => uploads.current.get(key) === entry && patch(key, { state: "ready" }),
      (e) => uploads.current.get(key) === entry && patch(key, { state: "error", error: String(e?.message ?? e) }),
    );

  const startUpload = (f: PendingFile) => {
    const promise = props.upload!(f.file!, props.target);
    const entry = { target: targetKey, promise };
    uploads.current.set(f.key, entry);
    patch(f.key, { state: "uploading", error: undefined });
    settle(f.key, entry);
    return promise;
  };

  useEffect(() => {
    kept?.files.forEach((f) => {
      const u = uploads.current.get(f.key);
      if (f.state === "uploading" && u) settle(f.key, u);
    });
  }, []);

  useEffect(() => {
    if (!draftKey) return;
    const empty = text === "" && quotes.length === 0 && snippets.length === 0 && files.length === 0;
    keepDraft<ComposerDraft>(draftKey, empty ? null : { text, quotes, snippets, files, uploads: uploads.current });
  }, [draftKey, text, quotes, snippets, files]);

  const addFiles = (list: File[]) => {
    if (!props.upload || !list.length) return;
    const added = list.map((file): PendingFile => {
      const big = tooLarge(file.size);
      return {
        key: `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
        name: file.name,
        size: file.size,
        file,
        preview: !big && file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined,
        state: big ? "error" : "uploading",
        error: big ?? undefined,
      };
    });
    setFiles((cur) => [...cur, ...added]);
    added.filter((f) => f.state !== "error").forEach(startUpload);
    area.current?.focus();
  };

  const removeFile = (key: string) => {
    uploads.current.delete(key);
    const gone = files.find((f) => f.key === key);
    if (gone?.preview) URL.revokeObjectURL(gone.preview);
    setFiles((list) => list.filter((f) => f.key !== key));
    area.current?.focus();
  };

  useEffect(() => {
    files.forEach((f) => {
      const u = uploads.current.get(f.key);
      if (u && u.target !== targetKey && f.file) startUpload(f);
    });
  }, [targetKey]);

  const live = useRef(files);
  live.current = files;
  useEffect(() => () => !draftKey && live.current.forEach((f) => f.preview && URL.revokeObjectURL(f.preview)), []);

  const failed = files.some((f) => f.state === "error");
  const crowded = tooMany(files.length);
  const canSend = (text.trim() !== "" || quotes.length > 0 || snippets.length > 0 || files.length > 0) && !failed && !crowded && !props.busy && !sending;
  const submit = async () => {
    const value = withQuotes(
      quotes.map((q) => ({ text: q.text, note: q.note })),
      text.trim(),
      snippets.map(({ label, text }) => ({ label, text })),
    );
    if (!canSend) return;
    setSending(true);
    try {
      const attachments = await Promise.all(
        files.map((f) => {
          const u = uploads.current.get(f.key);
          return u && u.target === targetKey ? u.promise : startUpload(f);
        }),
      );
      if ((await props.onSubmit(value, attachments)) === false) return;
      voice.sent();
      if (!props.keepText) {
        setText("");
        setQuotes([]);
        setSnippets([]);
        files.forEach((f) => f.preview && URL.revokeObjectURL(f.preview));
        uploads.current.clear();
        setFiles([]);
        if (draftKey) keepDraft(draftKey, null);
      }
    } catch {
    } finally {
      setSending(false);
    }
  };
  const textNow = useRef(text);
  textNow.current = text;
  const targetNow = useRef(props.target);
  targetNow.current = props.target;
  const [hostVoice, setHostVoice] = useState(false);
  const voiceTargetKey = `${props.target.host ?? ""}\n${props.target.sessionId ?? ""}`;
  useEffect(() => {
    if (!props.voiceReady || !props.transcribe) return setHostVoice(false);
    let live = true;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const check = () => {
      void props.voiceReady!(targetNow.current).then((ok) => {
        if (!live) return;
        setHostVoice(ok);
        if (!ok) timer = setTimeout(check, ++tries < 10 ? 1_000 : 60_000);
      });
    };
    check();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [voiceTargetKey, !!props.voiceReady]);
  const voice = useVoice({
    text: () => textNow.current,
    setText: (t) => {
      textNow.current = t;
      setText(t);
    },
    submit: () => void submit(),
    cue: props.voice?.cue,
    scope: props.voice?.scope,
    carry: props.voice?.carry,
    transcribe: hostVoice && props.transcribe ? (audio) => props.transcribe!(audio, targetNow.current) : undefined,
  });
  const voiceOn = voice.mode.phase !== "off";
  const [caret, setCaret] = useState(0);
  const [pick, setPick] = useState(0);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const mention = props.mentions?.length ? mentionAt(text, caret) : null;
  const offered = mention && dismissed !== text ? matchAgents(props.mentions!, mention.query) : [];
  useEffect(() => setPick(0), [mention?.query, offered.length]);
  const skillQuery = /^\s*\/([a-zA-Z0-9_-]*)$/.exec(text)?.[1]?.toLowerCase();
  const [catalog, setCatalog] = useState<{ scope: string; entries: PromptSkill[] }>();
  const skillScope = props.skills;
  const skillKey = skillScope ? `${skillScope.host}\n${skillScope.cwd}` : "";
  const showSkills = !!skillScope && skillQuery !== undefined && dismissed !== text;
  useEffect(() => {
    if (!showSkills || !skillScope) return;
    let live = true;
    void skillScope.load(skillScope.host, skillScope.cwd).then((entries) => {
      if (live) setCatalog({ scope: skillKey, entries });
    });
    return () => {
      live = false;
    };
  }, [showSkills, skillKey]);
  const matchingSkills =
    showSkills && catalog?.scope === skillKey ? catalog.entries.filter((skill) => skill.name.startsWith(skillQuery ?? "")).slice(0, 8) : [];
  useEffect(() => setPick(0), [skillQuery, matchingSkills.length]);
  const chooseSkill = (skill: PromptSkill) => {
    const value = `/${skill.name} `;
    setText(value);
    setCaret(value.length);
    area.current?.focus();
  };
  const routed = props.mentions ? leadingMention(text, props.mentions) : null;
  const hint = routed && props.mentionHint ? props.mentionHint(routed.agent) : null;
  const choose = (agent: Agent) => {
    if (!mention) return;
    const next = insertMention(text, mention.start, caret, handleOf(agent));
    setText(next.text);
    setCaret(next.caret);
    requestAnimationFrame(() => {
      const el = area.current;
      if (!el) return;
      el.focus();
      el.selectionStart = el.selectionEnd = next.caret;
    });
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const choices = matchingSkills.length || offered.length;
    if (choices && !e.nativeEvent.isComposing) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setPick((p) => (p + (e.key === "ArrowDown" ? 1 : choices - 1)) % choices);
        return;
      }
      if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
        e.preventDefault();
        if (matchingSkills.length) chooseSkill(matchingSkills[Math.min(pick, matchingSkills.length - 1)]);
        else choose(offered[Math.min(pick, offered.length - 1)]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setDismissed(text);
        return;
      }
    }
    if (e.key === "ArrowUp" && text === "" && props.onEditLastQueued?.()) {
      e.preventDefault();
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };
  return (
    <div
      className={`composer ${props.large ? "composer-large" : ""} ${dragging ? "composer-drop" : ""}`}
      onDragOver={(e) => {
        if (!props.upload || !dragHasFiles(e.dataTransfer)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(e) => {
        setDragging(false);
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        addFiles(Array.from(e.dataTransfer.files));
      }}
    >
      {voiceOn && (
        <VoiceBar
          state={voice.mode.phase === "waiting" && props.voice?.approval ? "Waiting for your approval" : VOICE_PHASE[voice.mode.phase]}
          phase={voice.mode.phase}
          canSpeak={voice.canSpeak}
          onStop={voice.stopSpeaking}
          onEnd={voice.toggleVoice}
        />
      )}
      {files.length > 0 && (
        <div className="attachments" aria-label="Attachments">
          {files.map((f) => (
            <PendingChip key={f.key} file={f} onRemove={() => removeFile(f.key)} />
          ))}
        </div>
      )}
      {crowded && (
        <div className="attachments-error error-line small" role="alert">
          {crowded}
        </div>
      )}
      {quotes.length > 0 && (
        <div className="composer-quotes" aria-label="Quoted">
          {quotes.map((q, i) => (
            <QuoteCard
              key={q.key}
              text={q.text}
              number={quotes.length > 1 ? i + 1 : undefined}
              note={q.note ?? ""}
              focus={focusQuote === q.key}
              onFocused={() => setFocusQuote(null)}
              onNote={(note) => setQuotes((list) => list.map((x) => (x.key === q.key ? { ...x, note } : x)))}
              onShow={q.range ? () => showQuoted(q.range!) : undefined}
              onDone={() => area.current?.focus()}
              onSend={() => void submit()}
              onRemove={() => {
                setQuotes((list) => list.filter((x) => x.key !== q.key));
                area.current?.focus();
              }}
            />
          ))}
        </div>
      )}
      {snippets.length > 0 && (
        <div className="composer-quotes" aria-label="Terminal output">
          {snippets.map((sn) => (
            <QuoteCard
              key={sn.key}
              text={sn.text}
              label={`${sn.label} · ${lineCount(sn.text) === 1 ? "1 line" : `${lineCount(sn.text)} lines`}`}
              removeLabel="Remove terminal output"
              onRemove={() => {
                setSnippets((list) => list.filter((x) => x.key !== sn.key));
                area.current?.focus();
              }}
            />
          ))}
        </div>
      )}
      {hint && (
        <div className="mention-route small" role="status">
          <AgentAvatar agent={routed!.agent} size="xs" />
          {hint}
        </div>
      )}
      {offered.length > 0 && (
        <div className="mention-list" id="mention-list" role="listbox" aria-label="Mates">
          {offered.map((a, i) => (
            <button
              type="button"
              className={`picker-item menu-item ${i === pick ? "active" : ""}`}
              key={a.id}
              id={`mention-${a.id}`}
              role="option"
              aria-selected={i === pick}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(a)}
            >
              <AgentAvatar agent={a} size="sm" />
              <span className="mention-name">{a.name}</span>
              {handleOf(a) !== a.name && <span className="muted small mention-handle">@{handleOf(a)}</span>}
              {a.about && <span className="muted small mention-about">{a.about}</span>}
            </button>
          ))}
        </div>
      )}
      {matchingSkills.length > 0 && (
        <div className="mention-list" id="skill-list" role="listbox" aria-label="Skills">
          {matchingSkills.map((skill, i) => (
            <button
              key={skill.name}
              id={`skill-${skill.name}`}
              type="button"
              className={`picker-item menu-item ${i === pick ? "active" : ""}`}
              role="option"
              aria-selected={i === pick}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => chooseSkill(skill)}
            >
              <span className="mention-name">/{skill.name}</span>
              {skill.description && <span className="muted small mention-about">{skill.description}</span>}
            </button>
          ))}
        </div>
      )}
      <textarea
        ref={area}
        aria-label="Message"
        rows={props.rows}
        maxLength={props.maxLength}
        placeholder={props.placeholder}
        value={text}
        aria-autocomplete={props.mentions || props.skills ? "list" : undefined}
        aria-expanded={props.mentions || props.skills ? offered.length + matchingSkills.length > 0 : undefined}
        aria-controls={matchingSkills.length ? "skill-list" : offered.length ? "mention-list" : undefined}
        aria-activedescendant={
          matchingSkills.length
            ? `skill-${matchingSkills[Math.min(pick, matchingSkills.length - 1)].name}`
            : offered.length
              ? `mention-${offered[Math.min(pick, offered.length - 1)].id}`
              : undefined
        }
        onChange={(e) => {
          setText(e.target.value);
          setCaret(e.target.selectionStart ?? e.target.value.length);
          voice.typed(e.target.value);
        }}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
        onKeyDown={onKeyDown}
        onPaste={(e) => {
          if (!props.upload) return;
          const pasted = pastedFiles(e.clipboardData);
          if (!pasted.length) return;
          e.preventDefault();
          addFiles(pasted);
        }}
        autoFocus
      />
      <div ref={toolbar} className={`composer-row ${props.settings ? "session-toolbar" : ""}`}>
        <div className="composer-controls">
          <button
            type="button"
            className="btn-icon attach-btn"
            aria-label="Attach files"
            disabled={!props.upload}
            title={props.upload ? "Attach files" : "Attachments are not supported here"}
            onClick={() => picker.current?.click()}
          >
            <Icon d={PAPERCLIP} size={16} />
          </button>
          {props.onDesign && (
            <button
              type="button"
              className="btn-icon attach-btn design-btn"
              aria-label="New design with Claude"
              title="New design with Claude: a Claude design sub-session beside this one"
              onClick={props.onDesign}
            >
              <EngineIcon engine="claude" size={16} />
            </button>
          )}
          {!voiceOn && (
            <button
              type="button"
              className={`btn-icon attach-btn mic-btn${voice.dictating ? " listening" : ""}`}
              aria-label={voice.unavailable ? "Dictate (not available here)" : voice.dictating ? "Stop dictation" : "Dictate"}
              aria-pressed={voice.dictating}
              aria-disabled={voice.unavailable ? true : undefined}
              title={voice.unavailable ?? (voice.dictating ? "Stop dictation (Esc)" : "Dictate")}
              onClick={voice.toggleDictation}
            >
              <Icon d={voice.dictating ? STOP : MIC} size={16} />
            </button>
          )}
          {props.voice && (
            <button
              type="button"
              className={`btn-icon attach-btn voice-btn${voiceOn ? " on" : ""}`}
              aria-label="Voice mode"
              aria-disabled={voice.unavailable ? true : undefined}
              aria-pressed={voiceOn}
              title={voice.unavailable ?? (voiceOn ? "Turn off voice mode (Esc)" : "Voice mode: talk, it sends after a pause and reads the answer aloud")}
              onClick={voice.toggleVoice}
            >
              <Icon d={WAVES} size={16} />
            </button>
          )}
          <input
            ref={picker}
            type="file"
            disabled={!props.upload}
            multiple
            hidden
            aria-label="Attach files"
            onChange={(e) => {
              addFiles(Array.from(e.currentTarget.files ?? []));
              e.currentTarget.value = "";
            }}
          />
          {props.settings ? (
            <div ref={settingsSlot} className={`composer-settings-slot ${compact ? "compact" : ""}`}>
              {!setupOpen && (
                <div key={compact ? "measure" : "options"} ref={settingsOptions} className="composer-settings-options" inert={compact || undefined}>
                  {props.children}
                </div>
              )}
              {compact && (
                <button
                  type="button"
                  ref={setup}
                  className={`btn-quiet composer-setup ${props.settings.full ? "permission-full" : ""}`}
                  aria-label={`${props.setupTitle ?? "Session setup"}: ${props.settings.label}`}
                  aria-haspopup="dialog"
                  aria-expanded={setupOpen}
                  title={props.settings.label}
                  onClick={() => setSetupOpen(!setupOpen)}
                >
                  <span className="setup-model">{props.settings.model}</span>
                  {!props.settings.full && props.settings.effort && <span className="setup-effort">· {capitalize(props.settings.effort)}</span>}
                  {props.settings.full && <Icon d="M12 22s7-3 7-10V5l-7-3-7 3v7c0 7 7 10 7 10Z" size={14} />}
                  <Icon d={CHEVRON_DOWN} size={12} />
                </button>
              )}
              {compact && setupOpen && (
                <AnchoredPopover anchor={setup} label={props.setupTitle ?? "Session setup"} variant="session-setup-popover" onClose={() => setSetupOpen(false)}>
                  <div className="popover-heading">
                    <strong>{props.setupTitle ?? "Session setup"}</strong>
                  </div>
                  <div className="setup-options">{props.children}</div>
                </AnchoredPopover>
              )}
            </div>
          ) : (
            props.children
          )}
        </div>
        {!props.settings && <span className="spacer" />}
        <button
          type="button"
          className="send"
          aria-label={props.queueing ? "Add to queue" : "Send"}
          title={props.queueing ? props.queueing.charAt(0).toUpperCase() + props.queueing.slice(1) : undefined}
          disabled={!canSend}
          onClick={submit}
        >
          {sending ? <span className="send-wait" aria-label="Uploading" /> : <Icon d={ARROW_UP} width={2.5} />}
        </button>
      </div>
      {voice.error && (
        <div className="voice-error error-line small" role="alert">
          {voice.error}
          {voice.unavailable && voice.away && (
            <a className="voice-away" href={location.href} target="_blank" rel="noopener noreferrer">
              {voice.away}
            </a>
          )}
        </div>
      )}
    </div>
  );
}

const VOICE_PHASE: Record<string, string> = {
  listening: "Listening",
  waiting: "Waiting for the mate",
  speaking: "Reading aloud",
};

function VoiceBar({ state, phase, canSpeak, onStop, onEnd }: { state: string; phase: string; canSpeak: boolean; onStop(): void; onEnd(): void }) {
  return (
    <div className={`voice-bar voice-${phase}`}>
      <span className="voice-dot" aria-hidden="true" />
      <span className="voice-state" role="status">
        Voice mode · {state}
      </span>
      {!canSpeak && <span className="muted small">Answers can't be read aloud in this browser</span>}
      <span className="spacer" />
      {phase === "speaking" && (
        <button type="button" className="btn-text" aria-label="Stop reading aloud" onClick={onStop}>
          Stop
        </button>
      )}
      <button type="button" className="btn-text" aria-label="Turn off voice mode" onClick={onEnd}>
        Turn off
      </button>
    </div>
  );
}

function QuoteCard(props: {
  text: string;
  label?: string;
  removeLabel?: string;
  number?: number;
  note?: string;
  focus?: boolean;
  onFocused?(): void;
  onNote?(note: string): void;
  onShow?(): void;
  onDone?(): void;
  onSend?(): void;
  onRemove(): void;
}) {
  const { text, label, removeLabel = "Remove quote", number, onRemove } = props;
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = body.current;
    if (el && !open) setCut(el.scrollHeight > el.clientHeight + 1);
  }, [text, open]);
  useEffect(() => {
    if (!props.focus) return;
    field.current?.focus();
    props.onFocused?.();
  }, [props.focus]);
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [props.note]);
  const commented = props.onNote !== undefined;
  return (
    <div className={`quote-card${open ? " open" : ""}${label ? " snippet" : ""}${commented ? " commented" : ""}`}>
      {label && <div className="quote-card-label">{label}</div>}
      {number !== undefined &&
        (props.onShow ? (
          <button
            type="button"
            className="quote-card-number"
            title="Show this part in the answer"
            aria-label={`Show part ${number} in the answer`}
            onClick={props.onShow}
          >
            {number}
          </button>
        ) : (
          <span className="quote-card-number" aria-hidden="true">
            {number}
          </span>
        ))}
      <div ref={body} className="quote-card-text">
        {text}
      </div>
      {(cut || open) && (
        <button type="button" className="btn-text" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Less" : "More"}
        </button>
      )}
      <button type="button" className="btn-icon" aria-label={removeLabel} title={removeLabel} onClick={onRemove}>
        <Icon d={CLOSE} size={12} />
      </button>
      {commented && (
        <textarea
          ref={field}
          className="quote-card-note"
          rows={1}
          value={props.note}
          placeholder="Comment on this part (optional)"
          aria-label={number !== undefined ? `Comment on part ${number}` : "Comment on this part"}
          onChange={(e) => props.onNote!(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              props.onSend?.();
            } else if ((e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) || e.key === "Escape") {
              e.preventDefault();
              props.onDone?.();
            }
          }}
        />
      )}
    </div>
  );
}

function useQuoteMarks(quotes: { range?: Range }[]) {
  useEffect(() => {
    const css = (globalThis as any).CSS;
    const Highlight = (globalThis as any).Highlight;
    if (!css?.highlights || !Highlight) return;
    const ranges = quotes.map((q) => q.range).filter((r): r is Range => !!r && r.startContainer.isConnected);
    if (ranges.length) css.highlights.set("yard-quoted", new Highlight(...ranges));
    else css.highlights.delete("yard-quoted");
    return () => css.highlights.delete("yard-quoted");
  }, [quotes]);
}

function showQuoted(range: Range) {
  if (!range.startContainer.isConnected) return;
  const el = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  el?.scrollIntoView({ block: "center", behavior: "smooth" });
}

function PendingChip({ file, onRemove }: { file: PendingFile; onRemove(): void }) {
  const [broken, setBroken] = useState(false);
  const { state } = file;
  return (
    <div className={`attachment attachment-${state}`} title={file.error ?? file.name}>
      {file.preview && !broken ? (
        <img className="attachment-thumb" src={file.preview} alt="" onError={() => setBroken(true)} />
      ) : (
        <span className="attachment-icon">
          <Icon d={FILE} size={16} />
        </span>
      )}
      <span className="attachment-text">
        <span className="attachment-name">{file.name || "file"}</span>
        <span className="attachment-meta">
          {state === "error" ? file.error : state === "uploading" ? `${humanSize(file.size)} · uploading` : humanSize(file.size)}
        </span>
      </span>
      <button type="button" className="attachment-remove" aria-label={`Remove ${file.name}`} onClick={onRemove}>
        <Icon d={CLOSE} size={12} />
      </button>
    </div>
  );
}

function SentAttachment({ attachment: a, load }: { attachment: Attachment; load(a: Attachment): Promise<string> }) {
  const image = isInlineImage(a.mime);
  const gallery = useContext(SessionImages);
  const [url, setUrl] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!image) return;
    let live = true;
    load(a).then(
      (u) => {
        if (live) setUrl(u);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [a.id, image]);
  return (
    <>
      <button
        type="button"
        className={`btn-quiet ${url ? "sent-image" : "attachment attachment-ready"}`}
        aria-label={`Open ${a.name}`}
        title={a.name}
        onClick={() => setOpen(true)}
      >
        {url ? (
          <img src={url} alt={a.name} />
        ) : (
          <>
            <span className="attachment-icon">
              <Icon d={FILE} size={16} />
            </span>
            <span className="attachment-text">
              <span className="attachment-name">{a.name}</span>
              <span className="attachment-meta">{humanSize(a.size)}</span>
            </span>
          </>
        )}
      </button>
      {open && (
        <AttachmentPreview
          key={a.id}
          name={a.name}
          image={image && gallery ? attachedImage(a) : undefined}
          load={() => load(a)}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

const NEW_TASK_DRAFT = "new";

function NewSession({
  state,
  actions,
  parent,
  onUsageAccount,
}: {
  state: State;
  actions: Actions;
  parent?: SessionMeta;
  onUsageAccount(account: UsageAccount): void;
}) {
  const [host, setHost] = useState(() => (parent ? hostOf(parent) : loadHost()));
  const target = parent ? hostOf(parent) : host === "local" || !state.connected || state.hosts.some((h) => h.id === host) ? host : "local";
  const draftKey = parent ? `new:${parent.id}` : NEW_TASK_DRAFT;
  const online = hostOnline(state, target);
  const models = modelsOn(state, target);
  const home = homeOn(state, target);
  const workspace = state.workspace[target] || home;
  const [loggingIn, setLoggingIn] = useState(false);
  const [choice, setChoice] = useState<Choice>(() => loadChoice(modelsOn(state, target), target, host));
  const choicePicked = useRef(false);
  const choose = (next: Choice) => {
    choicePicked.current = true;
    setChoice(next);
  };
  const [speed, setSpeed] = useState(STANDARD_SPEED.id);
  const tiers = choice.engine === "codex" ? models.codex?.find((model) => model.id === choice.model)?.serviceTiers : undefined;
  const serviceTier = tiers?.length ? (tiers.find((tier) => tier.id === speed)?.id ?? STANDARD_SPEED.id) : undefined;
  const accounts = accountsOn(state, target);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const pickKey = (engine: Engine) => `yard.account.${target}.${engine}`;
  const pickOf = (engine: Engine): string => {
    const wanted = picked[pickKey(engine)] ?? localStorage.getItem(pickKey(engine)) ?? DEFAULT_ACCOUNT;
    return accountChoices(accounts, engine).some((a) => a.id === wanted) ? wanted : DEFAULT_ACCOUNT;
  };
  const picks = Object.fromEntries(ENGINES.map((e) => [e, pickOf(e)])) as Record<Engine, string>;
  const selectedAccount = picks[choice.engine];
  useEffect(() => onUsageAccount({ host: target, engine: choice.engine, account: selectedAccount }), [onUsageAccount, target, choice.engine, selectedAccount]);
  const pickAccount = (engine: Engine, id: string) => {
    localStorage.setItem(pickKey(engine), id);
    setPicked({ ...picked, [pickKey(engine)]: id });
    const next = engine === choice.engine ? null : choiceOnEngine(models, engine, choice.effort);
    if (next) choose(next);
  };
  const [permission, setPermission] = useState<Permission>(() => {
    const saved = localStorage.getItem("yard.permission");
    return PERMISSIONS.some((p) => p.id === saved) ? (saved as Permission) : "ask";
  });
  const [cwd, setCwd] = useState(() => parent?.repo || parent?.cwd || loadFolder(target));
  const previousTarget = useRef(target);
  const [base, setBase] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  useEffect(() => setPending(false), [state.errorCount, state.connected]);
  const sent = useRef(false);
  sent.current = pending;
  useEffect(
    () => () => {
      if (!sent.current) return;
      draftOf<ComposerDraft>(draftKey)?.files.forEach((f) => f.preview && URL.revokeObjectURL(f.preview));
      keepDraft(draftKey, null);
    },
    [draftKey],
  );
  useEffect(() => {
    const changed = previousTarget.current !== target;
    if (changed) choicePicked.current = false;
    setChoice((current) => {
      const next =
        changed || (!choicePicked.current && loadDefaults("sessions")?.host === host) ? loadChoice(models, target, host) : validChoice(models, current);
      return next.engine === current.engine && next.model === current.model && next.effort === current.effort ? current : next;
    });
    if (previousTarget.current !== target) setCwd(loadFolder(target) || workspace);
    else setCwd((current) => current || loadFolder(target) || workspace);
    previousTarget.current = target;
  }, [models, target, workspace]);

  const recent = useMemo(() => {
    const fromSessions = Object.values(state.sessions)
      .filter((s) => hostOf(s) === target && !s.agent && !isAgentHome(s.cwd))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((s) => s.repo || s.cwd);
    return [...new Set([...readRecent(target), ...fromSessions])].slice(0, 12);
  }, [state.sessions, target]);

  const branchList = state.branches[branchKey(target, cwd)];
  useEffect(() => {
    if (!cwd || !online) return;
    actions.loadBranches(cwd, target);
  }, [cwd, target, online]);
  useEffect(() => setBase(null), [cwd, target]);
  const isRepo = !!branchList?.current;
  const inheritedBase = parent?.repo === cwd && parent?.branch && branchList?.branches?.includes(parent.branch) ? parent.branch : "";
  const startBase = base ?? inheritedBase;
  const gone = !!branchList?.missing;

  const start = async (text: string, attachments: Attachment[]) => {
    if (/^\/login\s*$/.test(text.trim()) && !attachments.length) {
      setLoggingIn(true);
      return;
    }
    if (/^\/connect\s*$/.test(text.trim()) && !attachments.length) {
      actions.go({ page: "connectors" });
      return;
    }
    const routed = parent ? null : leadingMention(text, state.agents);
    if (routed) {
      if (!routed.rest && !attachments.length) return false;
      setPending(true);
      const r = await actions.askAgent(
        routed.agent.id,
        routed.rest,
        attachments.map((a) => a.id),
      );
      setPending(false);
      if (r.error) {
        setAgentError(r.error);
        return false;
      }
      keepDraft(draftKey, null);
      return;
    }
    setAgentError(null);
    rememberSession({ ...choice, host: target, cwd });
    localStorage.setItem("yard.permission", permission);
    setPending(true);
    actions.create({
      ...choice,
      serviceTier,
      permission,
      account: picks[choice.engine] === DEFAULT_ACCOUNT ? undefined : picks[choice.engine],
      cwd,
      text,
      worktree: true,
      base: startBase || undefined,
      host: target === "local" ? undefined : target,
      parent: parent?.id,
      attachments: attachments.length ? attachments.map((a) => a.id) : undefined,
    });
  };
  const uploadTarget = useMemo<UploadTarget>(() => (target === "local" ? {} : { host: target }), [target]);
  const [agentError, setAgentError] = useState<string | null>(null);
  const toAgent = (agent: Agent) => `Goes to ${agent.name}`;

  return (
    <div className="new">
      <div className="new-inner">
        <h1>{parent ? "New linked session" : "What should we work on?"}</h1>
        {parent && (
          <button type="button" className="btn-text" onClick={() => actions.go({ page: "session", id: parent.id })}>
            Open parent {parent.title}
          </button>
        )}
        <Composer
          placeholder="Describe the task"
          rows={1}
          large
          keepText
          draft={draftKey}
          target={uploadTarget}
          skills={{ host: target, cwd, load: actions.listSkills }}
          upload={actions.upload}
          transcribe={actions.transcribe}
          voiceReady={actions.voiceReady}
          onSubmit={start}
          voice={{ scope: draftKey, cue: null, approval: false, carry: true }}
          mentions={parent ? undefined : state.agents}
          mentionHint={toAgent}
          settings={setupSettings(
            modelName(models, choice.engine, choice.model),
            accountName(accounts, choice.engine, selectedAccount),
            shownEffort(models, choice.engine, choice.model, choice.effort),
            permission,
          )}
          busy={pending || !online || !choice.model || !cwd || gone}
        >
          <ModelPicker
            models={models}
            value={choice}
            engines={pickerEngines(models, choice.engine)}
            onChange={choose}
            speed={{ value: speed, onChange: setSpeed }}
            accounts={picks}
          />
          <AccountPicker
            state={state}
            host={target}
            engine={choice.engine}
            account={picks[choice.engine]}
            onPick={pickAccount}
            onManage={() => actions.go({ page: "hosts", host: target, tab: "engines" })}
          />
          <EffortPicker models={models} value={choice} onChange={(effort) => choose({ ...choice, effort })} />
          <PermissionPicker engine={choice.engine} value={permission} onChange={setPermission} />
        </Composer>
        <div className="new-chips">
          {parent ? (
            <span className="muted small">{hostName(state, target)}</span>
          ) : (
            <HostPicker state={state} value={target} onChange={setHost} onAddHost={() => actions.go({ page: "hosts" })} />
          )}
          <FolderPicker
            host={target}
            home={home}
            workspace={workspace}
            value={cwd}
            recent={recent}
            dirs={state.dirs}
            listDirs={actions.listDirs}
            onChange={setCwd}
          />
          {isRepo && <BranchPicker current={branchList.current!} branches={branchList.branches ?? []} value={startBase} onChange={setBase} />}
          <span className="spacer" />
          {target !== "local" && !online ? (
            <span className="muted small">{hostName(state, target)} is offline</span>
          ) : (
            cwd &&
            branchList &&
            (gone ? (
              <span className="bad small">This folder no longer exists</span>
            ) : (
              <span className="muted small">{isRepo ? "New worktree" : "Works in the folder itself"}</span>
            ))
          )}
        </div>
        {agentError && (
          <div className="small error-line" role="alert">
            {agentError}
          </div>
        )}
        <EngineNotice state={state} host={target} engine={choice.engine} account={picks[choice.engine]} onLogin={() => setLoggingIn(true)} />
        {loggingIn && (
          <LoginDialog
            state={state}
            actions={actions}
            host={target}
            engine={choice.engine}
            account={picks[choice.engine]}
            onClose={() => setLoggingIn(false)}
          />
        )}
      </div>
    </div>
  );
}

const FOLDER = "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z";
const BRANCH = "M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM18 9a9 9 0 0 1-9 9";
const LAPTOP = "M4 5h16v11H4ZM2 20h20";
const CHECK = "M5 12l5 5 9-11";

export function useEscape(open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
}

function ChipMenu(props: {
  icon: ReactNode;
  label: ReactNode;
  menuLabel: string;
  title?: string;
  open: boolean;
  setOpen(open: boolean): void;
  wide?: boolean;
  children: ReactNode;
}) {
  const { open, setOpen } = props;
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <div className={`picker${props.wide ? " picker-wide" : ""}`}>
      <button type="button" ref={anchor} className="chip" aria-haspopup="dialog" aria-expanded={open} title={props.title} onClick={() => setOpen(!open)}>
        {props.icon}
        <span className="chip-label">{props.label}</span>
        <Icon d={CHEVRON_DOWN} size={12} />
      </button>
      {open && (
        <AnchoredPopover
          anchor={anchor}
          label={props.menuLabel}
          variant={`chip-popover${props.wide ? " chip-popover-wide" : ""}`}
          onClose={() => setOpen(false)}
        >
          <div className="chip-menu-content">{props.children}</div>
        </AnchoredPopover>
      )}
    </div>
  );
}

export function HostPicker(props: { state: State; value: string; onChange(host: string): void; onAddHost(): void; allowOffline?: boolean }) {
  const { state, value } = props;
  const [open, setOpen] = useState(false);
  const pick = (host: string) => {
    props.onChange(host);
    setOpen(false);
  };
  const remote = state.hosts.find((h) => h.id === value);
  return (
    <ChipMenu
      menuLabel="Hosts"
      icon={remote ? <Icon d={CLOUD} /> : <Icon d={LAPTOP} />}
      label={remote ? remote.name : hostName(state, "local")}
      title="Where the session runs"
      open={open}
      setOpen={setOpen}
    >
      <button type="button" className={`picker-item menu-item ${value === "local" ? "active" : ""}`} onClick={() => pick("local")}>
        <Icon d={LAPTOP} />
        <span className="menu-label">{hostName(state, "local")}</span>
      </button>
      {state.hosts.map((h) => {
        const online = hostOnline(state, h.id);
        return (
          <button
            type="button"
            key={h.id}
            className={`picker-item menu-item ${value === h.id ? "active" : ""}`}
            disabled={!online && !props.allowOffline}
            onClick={() => pick(h.id)}
          >
            <Icon d={CLOUD} />
            <span className="menu-label">{h.name}</span>
            {!online && <span className="muted small menu-aside">{h.status === "error" ? "unreachable" : h.status}</span>}
          </button>
        );
      })}
      <div className="menu-divider" />
      <button type="button" className="picker-item menu-item" onClick={props.onAddHost}>
        <Icon d={PLUS} />
        <span>Add a host…</span>
      </button>
    </ChipMenu>
  );
}

const tauriInvoke = (): ((cmd: string, args: object) => Promise<unknown>) | undefined => (window as any).__TAURI__?.core?.invoke;

const parentOf = (path: string) => (path.lastIndexOf("/") <= 0 ? "/" : path.slice(0, path.lastIndexOf("/")));
const joinPath = (dir: string, name: string) => (dir.endsWith("/") ? dir + name : `${dir}/${name}`);
const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1) || path;

export function FolderPicker(props: {
  host: string;
  home: string;
  workspace: string;
  value: string;
  recent: string[];
  dirs: State["dirs"];
  listDirs(path: string, host: string): void;
  onChange(path: string): void;
  placeholder?: string;
}) {
  const { host, home, workspace, value, recent } = props;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open) {
      setQuery("");
      setCursor(0);
    }
  }, [open]);

  const browsing = query.startsWith("/") || query.startsWith("~");
  const expanded = query.replace(/^~(?=\/|$)/, home);
  const dir = browsing ? (expanded.endsWith("/") ? expanded.replace(/(.)\/+$/, "$1") : parentOf(expanded)) : "";
  const stem = browsing && !expanded.endsWith("/") ? baseName(expanded) : "";
  const listing = browsing ? props.dirs[branchKey(host, dir)] : undefined;
  useEffect(() => {
    if (!open || !browsing || !dir) return;
    const timer = setTimeout(() => props.listDirs(dir, host), 120);
    return () => clearTimeout(timer);
  }, [open, browsing, dir, host]);

  const projects = props.dirs[branchKey(host, workspace)];
  useEffect(() => {
    if (open && workspace) props.listDirs(workspace, host);
  }, [open, workspace, host]);

  type Row = { path: string; name: string; detail: string; git?: boolean; browse?: boolean; section?: string };
  const rows: Row[] = useMemo(() => {
    if (browsing) {
      const lower = stem.toLowerCase();
      const children = (listing?.dirs ?? [])
        .filter((d) => d.name.toLowerCase().startsWith(lower) && (lower.startsWith(".") || !d.name.startsWith(".")))
        .slice(0, 200)
        .map((d) => ({ path: joinPath(dir, d.name), name: d.name, detail: "", git: d.git, browse: true }));
      const self = !stem && dir && !listing?.missing && !listing?.file && !listing?.error ? [{ path: dir, name: `Use ${tilde(dir, home)}`, detail: "" }] : [];
      return [...self, ...children];
    }
    const lower = query.toLowerCase();
    const gitIn = new Map((projects?.dirs ?? []).map((d) => [joinPath(workspace, d.name), d.git]));
    const recents = recent
      .filter((p) => p.toLowerCase().includes(lower))
      .slice(0, lower ? 12 : 5)
      .map((p) => ({ path: p, name: baseName(p), detail: tilde(p, home), git: gitIn.get(p), browse: true, section: "Recent" }));
    const shown = new Set(recents.map((r) => r.path));
    const inWorkspace = (projects?.dirs ?? [])
      .filter((d) => !d.name.startsWith(".") && d.name.toLowerCase().includes(lower))
      .map((d) => ({ path: joinPath(workspace, d.name), name: d.name, detail: "", git: d.git, browse: true, section: `In ${tilde(workspace, home)}` }))
      .filter((r) => !shown.has(r.path))
      .slice(0, 200);
    return [...recents, ...inWorkspace];
  }, [browsing, stem, listing, dir, query, recent, home, projects, workspace]);
  useEffect(() => setCursor(0), [query]);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-row="${cursor}"]`)?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  const pick = (path: string) => {
    props.onChange(path);
    setOpen(false);
  };
  const browseInto = (path: string) => setQuery(`${tilde(path, home)}/`);
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    const row = rows[cursor];
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setCursor((c) => Math.min(c + 1, rows.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((c) => Math.max(c - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (row) pick(row.path);
    } else if (e.key === "Tab" && row?.browse) {
      e.preventDefault();
      browseInto(row.path);
    }
  };
  const invoke = host === "local" ? tauriInvoke() : undefined;
  const chooseInFinder = async () => {
    setOpen(false);
    try {
      const picked = await invoke!("plugin:dialog|open", { options: { directory: true, multiple: false, defaultPath: value || home } });
      if (typeof picked === "string") props.onChange(picked);
    } catch (err) {
      console.error("folder dialog failed", err);
    }
  };

  return (
    <ChipMenu
      icon={<Icon d={FOLDER} />}
      label={value ? baseName(value) : (props.placeholder ?? "Choose a folder")}
      menuLabel="Folders"
      title={value}
      open={open}
      setOpen={setOpen}
      wide
    >
      <input
        className="menu-search"
        autoFocus
        placeholder="Search folders, or type a path"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={onKey}
        spellCheck={false}
        aria-label="Folder"
      />
      <div className="menu-list" ref={list} role="listbox">
        {rows.map((row, i) => [
          row.section && row.section !== rows[i - 1]?.section && (
            <div key={`head-${row.section}`} className="picker-head">
              {row.section}
            </div>
          ),
          <div
            key={row.path + i}
            data-row={i}
            role="option"
            aria-selected={i === cursor}
            className={`picker-item menu-item folder-row ${i === cursor ? "cursor" : ""} ${row.path === value ? "active" : ""}`}
            onMouseEnter={() => setCursor(i)}
            onClick={() => pick(row.path)}
          >
            <Icon d={row.git ? BRANCH : FOLDER} />
            <span className="folder-name">{row.name}</span>
            {row.detail && <span className="muted small folder-detail">{row.detail}</span>}
            {row.path === value && <Icon d={CHECK} />}
            {row.browse && (
              <button
                type="button"
                className="btn-icon folder-open"
                aria-label={`Open ${row.name}`}
                title="Show the folders inside (Tab)"
                onClick={(e) => {
                  e.stopPropagation();
                  browseInto(row.path);
                }}
              >
                <Icon d={CHEVRON_RIGHT} size={12} />
              </button>
            )}
          </div>,
        ])}
        {browsing && listing?.missing && <div className="picker-empty">{tilde(listing.missing, home)} doesn’t exist.</div>}
        {browsing && listing?.file && <div className="picker-empty">{tilde(listing.file, home)} is a file, not a folder.</div>}
        {browsing && listing?.error && <div className="picker-empty">{listing.error}</div>}
        {browsing && listing && !listing.error && !listing.missing && !listing.file && rows.length === 0 && (
          <div className="picker-empty">
            No folder in {tilde(dir, home)} starts with “{stem}”.
          </div>
        )}
        {browsing && !listing && <div className="picker-empty">Loading…</div>}
        {!browsing && rows.length === 0 && (
          <div className="picker-empty">
            {!projects && !query
              ? "Loading…"
              : query
                ? "No folder matches. Start with / or ~ to type a path."
                : "No folders here yet. Start with / or ~ to type a path."}
          </div>
        )}
      </div>
      {(!browsing || invoke) && <div className="menu-divider" />}
      {!browsing && (
        <button type="button" className="picker-item menu-item" onClick={() => browseInto(workspace || home || "/")}>
          <Icon d={FOLDER} />
          <span>Browse folders…</span>
        </button>
      )}
      {invoke && (
        <button type="button" className="picker-item menu-item" onClick={chooseInFinder}>
          <Icon d={FOLDER} />
          <span>Choose in Finder…</span>
        </button>
      )}
    </ChipMenu>
  );
}

export function BranchPicker(props: { current: string; branches: string[]; value: string; onChange(base: string): void }) {
  const { current, value } = props;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (open) setQuery("");
  }, [open]);
  const options = useMemo(() => {
    const all = [current, ...props.branches.filter((b) => b !== current)];
    const lower = query.toLowerCase();
    return all.filter((b) => b.toLowerCase().includes(lower)).slice(0, 200);
  }, [current, props.branches, query]);
  const pick = (b: string) => {
    props.onChange(b === current ? "" : b);
    setOpen(false);
  };
  const shown = value || current;
  return (
    <ChipMenu icon={<Icon d={BRANCH} />} label={shown} menuLabel="Branches" title="Branch the worktree starts from" open={open} setOpen={setOpen}>
      <input
        className="menu-search"
        autoFocus
        placeholder="Search branches"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && options[0] && pick(options[0])}
        spellCheck={false}
        aria-label="Base branch"
      />
      <div className="menu-list">
        {options.map((b) => (
          <button type="button" key={b} className={`picker-item menu-item ${b === shown ? "active" : ""}`} onClick={() => pick(b)}>
            <span className="folder-name">{b}</span>
            {b === current && <span className="muted small menu-aside">current</span>}
          </button>
        ))}
        {options.length === 0 && <div className="picker-empty">No branch matches.</div>}
      </div>
    </ChipMenu>
  );
}

function slackTextsOf(item: Item): string[] {
  if (item.kind === "assistant") return [item.text];
  if (item.kind !== "user" || item.origin?.kind !== "slack") return [];
  return item.origin.watched ? (watchedNotice(item.text)?.messages.map((m) => m.text) ?? []) : [item.text];
}

function slackMentionIds(texts: string[], flat: boolean): string[] {
  return texts.flatMap((t) => mentionedIds(t, flat));
}

function useSlackNames(items: Item[], agentId: string | undefined, actions: Actions): Record<string, string> {
  const [names, setNames] = useState<Record<string, string>>({});
  const asked = useRef(new Set<string>());
  useEffect(() => {
    const ids = items
      .flatMap((item) => slackMentionIds(slackTextsOf(item), item.kind === "user" && item.origin?.kind === "slack" && !!item.origin.watched))
      .filter((id) => !asked.current.has(id));
    if (!ids.length) return;
    for (const id of new Set(ids)) asked.current.add(id);
    let live = true;
    void actions.slackNames([...new Set(ids)], agentId).then((found) => {
      if (live && Object.keys(found).length) setNames((known) => ({ ...known, ...found }));
    });
    return () => {
      live = false;
    };
  }, [items, agentId, actions]);
  return names;
}

function SessionView({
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
  before?: React.ReactNode;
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
  const said = useMemo(() => voiceCue(items), [items]);
  const saidKey = useRef(said?.key);
  const [cue, setCue] = useState<{ n: number; cue: Cue } | null>(null);
  useEffect(() => {
    if (said?.key === saidKey.current) return;
    saidKey.current = said?.key;
    if (said) setCue((c) => ({ n: (c?.n ?? 0) + 1, cue: said.cue }));
  }, [said?.key]);
  const approval = meta.status === "needs_approval";
  const voice = useMemo(() => ({ scope: meta.id, cue, approval }), [meta.id, cue, approval]);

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
  const place = state.slack?.places?.find((p) => p.sessionId === meta.id);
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
      else if (it.kind === "assistant" && waiting) {
        keys.add(it.key);
        waiting = false;
      }
    }
    return keys;
  }, [items, agent?.id]);
  const lastAnswerKey = useMemo(() => [...answerKeys].pop(), [answerKeys]);
  const loadAttachment = (a: Attachment) => actions.attachmentUrl(meta.id, a);
  const [starting, setStarting] = useState(false);
  useEffect(() => setStarting(false), [meta.status, state.errorCount, state.connected]);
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
        />
      )}
    </Fragment>
  );

  return (
    <FileLinks.Provider value={openFile}>
      <SessionImages.Provider value={imageSession}>
        <MarkdownSession.Provider value={{ id: meta.id, engine: ENGINE_NAME[meta.engine], actions, items, busy }}>
          <div className={`session ${!wide && workspace ? "workspace-open" : ""}${expanded ? " session-canvas" : ""}${canvasChat ? " canvas-chat-open" : ""}`}>
            <main
              className={`thread${linkDrop ? " session-link-drop" : ""}`}
              inert={expanded && !canvasChat}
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
                <AgentBar state={state} agent={agent} actions={actions} host={host} busy={busy && !earlier}>
                  {busy && online && !meta.slackAccess && (
                    <button type="button" className="btn-text" onClick={() => actions.interrupt(meta.id)}>
                      Stop
                    </button>
                  )}
                  {!noPane &&
                    (wide ? (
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
                        className="btn-text workspace-toggle"
                        ref={workspaceOpenButton}
                        aria-controls="session-workspace"
                        aria-expanded={workspaceShown}
                        onClick={openWorkspace}
                      >
                        Workspace
                      </button>
                    ))}
                </AgentBar>
              ) : (
                <header className="bar">
                  <MenuButton />
                  <h1>{meta.title}</h1>
                  <code className="muted">{meta.branch || changes?.branch || tilde(meta.cwd, homeOn(state, host))}</code>
                  <SessionPullRequest
                    sessionId={meta.id}
                    online={online}
                    busy={busy}
                    pr={state.pr[meta.id]}
                    load={actions.loadPr}
                    onReview={() => actions.go({ page: "review", id: meta.id })}
                  />
                  {sessionAccount && (
                    <span className="muted small session-account" title="The account this session runs under. It can't be changed mid-session.">
                      {sessionAccount}
                    </span>
                  )}
                  {host !== "local" && (
                    <span className="muted small bar-host">
                      <Cloud size={13} />
                      {hostName(state, host)}
                      {!online && " · offline"}
                    </span>
                  )}
                  <span className="spacer" />
                  <MobileSetupButton mobile={state.mobile} hostMobile={state.hostMobile} open={() => actions.go({ page: "hosts" })} />
                  {wide ? (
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
                  )}
                  {busy && online && (
                    <button type="button" className="btn-text" onClick={() => actions.interrupt(meta.id)}>
                      Stop
                    </button>
                  )}
                  {online && (
                    <DeleteButton
                      key={meta.id}
                      worktree={!!(meta.branch && meta.repo)}
                      onConfirm={(removeWorktree) => actions.remove(meta.id, removeWorktree)}
                    />
                  )}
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
                  {place && agent && !embedded && (
                    <div className="note agent-earlier">
                      {place.name}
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
                      hint={queuedHint(meta.engine)}
                      onSteer={meta.status === "running" && canSteer(meta.engine) ? (id) => actions.steerQueued(meta.id, id) : undefined}
                      onEdit={(id) => actions.unqueue(meta.id, id)}
                      onRemove={(id) => actions.unqueue(meta.id, id, true)}
                    />
                  )}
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
                    queueing={busy ? (sharedDm ? "Sends when the next turn starts" : queuedHint(meta.engine)) : undefined}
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
                    voiceReady={actions.voiceReady}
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
                        <ModelPicker
                          models={models}
                          value={{ engine: meta.engine, model: meta.model, effort: meta.effort }}
                          engines={pickerEngines(models, meta.engine)}
                          onChange={(c) => actions.setModel(meta.id, c.model, c.effort)}
                          speed={{ value: meta.serviceTier ?? STANDARD_SPEED.id, onChange: (tier) => actions.setServiceTier(meta.id, tier), nextTurn: busy }}
                          handoff={{ blocked: busy, onConfirm: (c) => actions.handoff(meta.id, c.engine, c.model, c.effort) }}
                          accounts={{ [meta.engine]: accountOf(meta) }}
                        />
                        <AccountPicker state={state} host={host} engine={meta.engine} account={accountOf(meta)} onManage={() => actions.go({ page: "new" })} />
                        <EffortPicker
                          models={models}
                          value={{ engine: meta.engine, model: meta.model, effort: meta.effort }}
                          onChange={(effort) => actions.setModel(meta.id, meta.model, effort)}
                        />
                        <PermissionPicker engine={meta.engine} value={meta.permission ?? "ask"} onChange={(p) => actions.setPermission(meta.id, p)} />
                      </>
                    )}
                  </Composer>
                </div>
              )}
            </main>
            {(!noPane || (wide && artifact)) && (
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
  );
}

function DeleteButton({ worktree, onConfirm }: { worktree: boolean; onConfirm(removeWorktree: boolean): void }) {
  const [armed, setArmed] = useState(false);
  const answer = (e: { detail: number }, removeWorktree?: boolean) => {
    if (e.detail >= 2) return;
    onConfirm(removeWorktree ?? false);
  };
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), worktree ? 5000 : 3000);
    return () => clearTimeout(timer);
  }, [armed]);
  if (worktree && armed) {
    return (
      <>
        <button type="button" className="btn-text bar-choice bar-armed" onClick={(e) => answer(e, false)}>
          <span className="label-wide">Delete session</span>
          <span className="label-narrow">Delete</span>
        </button>
        <button type="button" className="btn-text bar-choice bar-armed" onClick={(e) => answer(e, true)}>
          <span className="label-wide">Delete and remove worktree</span>
          <span className="label-narrow">Delete + worktree</span>
        </button>
      </>
    );
  }
  return (
    <button type="button" className={armed ? "btn-text bar-choice bar-armed" : "btn-text bar-choice"} onClick={(e) => (armed ? answer(e) : setArmed(true))}>
      {armed ? "Delete session?" : "Delete"}
    </button>
  );
}

function QuoteReply({ sessionId }: { sessionId: string }) {
  const [at, setAt] = useState<{ left: number; top: number; below: boolean; text: string; range: Range } | null>(null);
  useEffect(() => {
    const answerOf = (n: Node | null) => (n instanceof Element ? n : n?.parentElement)?.closest("[data-quotable]") ?? null;
    const update = () => {
      const sel = document.getSelection();
      const box = sel && !sel.isCollapsed && sel.rangeCount > 0 ? answerOf(sel.anchorNode) : null;
      const text = sel?.toString() ?? "";
      if (!box || box !== answerOf(sel!.focusNode) || !text.trim()) return setAt(null);
      const r = sel!.getRangeAt(0).getBoundingClientRect();
      const below = r.top < 48 || window.matchMedia("(hover: none)").matches;
      setAt({
        left: Math.min(Math.max(r.left + r.width / 2, 48), window.innerWidth - 48),
        top: below ? r.bottom : r.top,
        below,
        text,
        range: sel!.getRangeAt(0).cloneRange(),
      });
    };
    document.addEventListener("selectionchange", update);
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      document.removeEventListener("selectionchange", update);
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, []);
  if (!at) return null;
  return createPortal(
    <button
      type="button"
      className={`btn quote-reply${at.below ? " below" : ""}`}
      style={{ left: at.left, top: at.top }}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        quoteInComposer(sessionId, at.text, at.range);
        document.getSelection()?.removeAllRanges();
        setAt(null);
      }}
    >
      <Icon d={REPLY} />
      Comment
    </button>,
    document.body,
  );
}

function PendingList({
  pending,
  busy,
  hint,
  onSteer,
  onEdit,
  onRemove,
}: {
  pending: PendingMessage[];
  busy: boolean;
  hint: string;
  onSteer?(id: string): void;
  onEdit(id: string): void;
  onRemove(id: string): void;
}) {
  if (pending.length === 0) return null;
  return (
    <section className="pending" aria-label="Waiting to send">
      <div className="muted small">{busy ? `Queued: ${hint}` : "Not sent: the last turn did not finish. It goes with your next message."}</div>
      {pending.map((p) => {
        const { quotes, text } = splitQuotes(p.text);
        return (
          <div className="pending-row" key={p.id}>
            <span className="pending-text">{text || quotes.map((q) => q.note || q.text).join(" ") || p.attachments?.map((a) => a.name).join(", ")}</span>
            {quotes.length > 0 && (
              <span className="muted small">
                {quotes.some((q) => q.note)
                  ? quotes.length === 1
                    ? "1 comment"
                    : `${quotes.length} comments`
                  : quotes.length === 1
                    ? "1 quote"
                    : `${quotes.length} quotes`}
              </span>
            )}
            {!!p.attachments?.length && <span className="muted small">{p.attachments.length === 1 ? "1 file" : `${p.attachments.length} files`}</span>}
            {onSteer && !(p.origin?.kind === "slack" && p.origin.fromCrew === true) && (
              <button type="button" className="btn-text pending-action pending-steer" title="Send to the current turn" onClick={() => onSteer(p.id)}>
                Steer
              </button>
            )}
            <button type="button" className="btn-text pending-action" aria-label="Edit" title="Back to the reply box (↑)" onClick={() => onEdit(p.id)}>
              Edit
            </button>
            <button type="button" className="btn-icon" aria-label="Remove from queue" title="Remove" onClick={() => onRemove(p.id)}>
              <Icon d={CLOSE} size={12} />
            </button>
          </div>
        );
      })}
    </section>
  );
}

function BubbleText({ text }: { text: string }) {
  const commented = splitComments(text);
  if (commented) {
    const rest = commented.text.replace(/^\n+/, "");
    return (
      <div className="bubble-parts">
        <ol className="bubble-comments" aria-label="Comments on parts of the answers">
          {commented.quotes.map((q, i) => (
            <li key={i} className="bubble-comment">
              {commented.quotes.length > 1 && (
                <span className="quote-card-number" aria-hidden="true">
                  {i + 1}
                </span>
              )}
              <blockquote className="bubble-quote">{q.text}</blockquote>
              {q.note && <div className="bubble-comment-note">{q.note}</div>}
            </li>
          ))}
        </ol>
        {rest && <BubbleText text={rest} />}
      </div>
    );
  }
  const blocks = fenceSegments(text);
  if (blocks.length === 1 && !blocks[0].code) return <QuotedText text={text} />;
  return (
    <div className="bubble-parts">
      {blocks.map((b, i) =>
        b.code ? (
          <pre key={i} className="bubble-code">
            {b.text}
          </pre>
        ) : (
          <QuotedText key={i} text={b.text} block />
        ),
      )}
    </div>
  );
}

function QuotedText({ text, block }: { text: string; block?: boolean }) {
  const parts = quoteSegments(text);
  if (parts.length === 1 && !parts[0].quote) return block ? <div>{text}</div> : text;
  return (
    <div className="bubble-parts">
      {parts.map((part, i) =>
        part.quote ? (
          <blockquote key={i} className="bubble-quote">
            {part.text}
          </blockquote>
        ) : (
          <div key={i}>{part.text}</div>
        ),
      )}
    </div>
  );
}

const FOLD_LINES = 12;

function UserBubble({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const lines = text.split("\n");
  if (lines.length <= FOLD_LINES)
    return (
      <div className="bubble">
        <BubbleText text={text} />
      </div>
    );
  return (
    <div className="bubble">
      <BubbleText text={expanded ? text : lines.slice(0, FOLD_LINES).join("\n")} />
      <button type="button" className="btn-text bubble-toggle" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? "Show less" : `Show more (${lines.length - FOLD_LINES === 1 ? "1 line" : `${lines.length - FOLD_LINES} lines`})`}
      </button>
    </div>
  );
}

export function CopyBlock({ text, className, label = "Copy" }: { text: string; className: string; label?: string }) {
  return (
    <div className={`copy-block ${className}-block`}>
      <pre className={className}>{text}</pre>
      <CopyButton text={text} label={label} className="copy-corner" />
    </div>
  );
}

type OnDecide = (requestId: string, decision: "allow" | "allow_always" | "deny", answers?: Record<string, string>) => void;

export function ApprovalCard({ item, onDecide, asker }: { item: Extract<Item, { kind: "approval" }>; onDecide: OnDecide; asker?: string }) {
  if (item.questions?.length) return <QuestionCard item={item} questions={item.questions} onDecide={onDecide} asker={asker ?? "The mate"} />;
  const slackAccess = item.approvalKind === "slackAccess";
  return (
    <div className="approval">
      <div className="approval-title">
        {slackAccess ? "Approve tool access for this Slack request?" : item.approvalKind === "command" ? "Allow this command?" : "Allow this?"}
      </div>
      <div className="approval-what-row">
        {slackAccess ? <span className="approval-what">{item.title}</span> : <code className="approval-what">{item.title}</code>}
        {item.approvalKind === "command" && item.title.trim() && <CopyButton text={item.title} label="Copy command" />}
      </div>
      {item.detail && <div className="muted small">{item.detail}</div>}
      {slackAccess && item.decision === null && !item.unanswered && (
        <div className="muted small">Always allow approves this request and grants Plan only for future requests to this mate.</div>
      )}
      {item.decision === null && !item.unanswered ? (
        <div className="row">
          <button type="button" className="btn-primary" disabled={item.sending} onClick={() => onDecide(item.requestId, "allow")}>
            {slackAccess ? "Approve once" : "Allow once"}
          </button>
          <button type="button" className="btn" disabled={item.sending} onClick={() => onDecide(item.requestId, "allow_always")}>
            {slackAccess ? `Always allow ${item.detail}` : "Always allow"}
          </button>
          <button type="button" className="btn-text" disabled={item.sending} onClick={() => onDecide(item.requestId, "deny")}>
            Deny
          </button>
        </div>
      ) : (
        <div className="muted small">
          {item.decision === null
            ? "Not answered before the turn ended"
            : item.decision === "deny"
              ? "Denied"
              : item.decision === "allow_always"
                ? "Always allowed"
                : "Allowed"}
        </div>
      )}
    </div>
  );
}

function QuestionCard({
  item,
  questions,
  onDecide,
  asker,
}: {
  item: Extract<Item, { kind: "approval" }>;
  questions: Question[];
  onDecide: OnDecide;
  asker: string;
}) {
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const open = item.decision === null && !item.unanswered;
  const answers = answersFrom(questions, picks);
  const set = (q: Question, pick: Pick) => setPicks((p) => ({ ...p, [q.question]: pick }));
  return (
    <div className="approval question-card">
      <div className="approval-title">{questions.length > 1 ? `${asker} has ${questions.length} questions` : `${asker} has a question`}</div>
      {questions.map((q, qi) => {
        const pick = picks[q.question] ?? noPick;
        const given = item.answers?.[q.question];
        return (
          <div key={qi} className="question" role="group" aria-label={q.question}>
            <div className="question-head">
              {q.header && <span className="question-chip">{q.header}</span>}
              <span className="question-text">{q.question}</span>
            </div>
            {open ? (
              <>
                {q.options.length > 0 && (
                  <div className="question-options" role={q.multiSelect ? "group" : "radiogroup"} aria-label={q.question}>
                    {q.options.map((o) => (
                      <button
                        key={o.label}
                        type="button"
                        role={q.multiSelect ? "checkbox" : "radio"}
                        aria-checked={pick.labels.includes(o.label)}
                        className="question-option"
                        disabled={item.sending}
                        onClick={() => set(q, toggle(q, pick, o.label))}
                      >
                        <span className={`question-mark ${q.multiSelect ? "question-mark-box" : ""}`} aria-hidden="true" />
                        <span className="question-option-words">
                          <span className="question-option-label">{o.label}</span>
                          {o.description && <span className="muted small">{o.description}</span>}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {q.other !== false && (
                  <input
                    className="field question-other"
                    type={q.secret ? "password" : "text"}
                    autoComplete="off"
                    placeholder={!q.options.length ? "Your answer" : q.multiSelect ? "Something else (optional)" : "Something else"}
                    aria-label={q.options.length ? `Something else: ${q.question}` : `Answer: ${q.question}`}
                    value={pick.other}
                    disabled={item.sending}
                    onChange={(e) => set(q, typeOther(q, pick, e.target.value))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && answers && !item.sending) onDecide(item.requestId, "allow", answers);
                    }}
                  />
                )}
                {q.multiSelect && <div className="muted small">Choose any that apply.</div>}
              </>
            ) : (
              given && <div className="question-answer">{given}</div>
            )}
          </div>
        );
      })}
      {open ? (
        <div className="row">
          <button
            type="button"
            className="btn-primary"
            disabled={!answers || item.sending}
            onClick={() => answers && onDecide(item.requestId, "allow", answers)}
          >
            {questions.length > 1 ? "Send answers" : "Send answer"}
          </button>
          <button type="button" className="btn-text" disabled={item.sending} onClick={() => onDecide(item.requestId, "deny")}>
            Skip
          </button>
        </div>
      ) : (
        <div className="muted small">
          {item.decision === null
            ? "Not answered before the turn ended"
            : item.decision === "deny"
              ? "Skipped"
              : item.answers && Object.keys(item.answers).length
                ? "Answered"
                : "Sent without answers"}
        </div>
      )}
    </div>
  );
}

export function QueueNotice({ reason, starting, onStart }: { reason: string; starting: boolean; onStart(): void }) {
  return (
    <div className="queued-line">
      <span>Queued: {reason}.</span>
      <button type="button" className="btn" disabled={starting} onClick={onStart}>
        Start anyway
      </button>
    </div>
  );
}

function noticeLink(url: string): { href: string; label: string } | null {
  const href = webHref(url);
  if (!href) return null;
  try {
    const { hostname } = new URL(href);
    return { href, label: /(^|\.)slack\.com$/.test(hostname) ? "Open in Slack" : hostname };
  } catch {
    return null;
  }
}

function WatchedNotice({ notice, names }: { notice: NonNullable<ReturnType<typeof watchedNotice>>; names: Record<string, string> }) {
  return (
    <div className="watched-notice">
      {notice.messages.map((m, i) => {
        const link = noticeLink(m.link);
        return (
          <div className="watched-message" key={m.ts || i}>
            <div className="watched-head">
              <strong>{m.from || "Someone"}</strong>
              {m.repeated > 0 && <span className="muted"> · the same words {m.repeated + 1} times</span>}
              {m.at && <span className="muted"> · {m.at}</span>}
              {link && (
                <a className="watched-link" href={link.href} target="_blank" rel="noopener noreferrer">
                  {link.label}
                </a>
              )}
            </div>
            <div className="slack-text watched-text">
              <SlackBody text={m.text} names={names} flat />
            </div>
          </div>
        );
      })}
      {notice.more && <p className="muted small watched-more">{notice.more}</p>}
    </div>
  );
}

const hourOf = (at: number) => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function ItemView(props: {
  item: Item;
  link?: string;
  onOpen(sessionId: string): void;
  queued: boolean;
  starting: boolean;
  loadAttachment(a: Attachment): Promise<string>;
  onStart(): void;
  onDecide: OnDecide;
  asker?: string;
  agents: Agent[];
  names?: Record<string, string>;
  mate?: boolean;
}) {
  const { item, onDecide } = props;
  switch (item.kind) {
    case "user": {
      const origin = originLabel(item.origin);
      if (!item.attachments?.length && !origin)
        return (
          <>
            <UserBubble text={item.text} />
            {item.at != null && <span className="msg-time bubble-time">{hourOf(item.at)}</span>}
          </>
        );
      const from = origin && props.agents.find((a) => a.id === origin.agentId);
      const notice = item.origin?.kind === "slack" && item.origin.watched ? watchedNotice(item.text) : null;
      return (
        <div className={notice ? "user-message user-message-notice" : "user-message"}>
          {origin && (
            <div
              className={`origin-badge origin-${item.origin!.kind}`}
              title={item.origin!.kind === "slack" ? "Its answer is posted back to the Slack thread." : undefined}
            >
              {from ? <AgentAvatar agent={from} size="xs" /> : <span className="origin-dot" aria-hidden="true" />}
              {origin.text}
            </div>
          )}
          {item.attachments?.length ? (
            <div className="attachments attachments-sent">
              {item.attachments.map((a) => (
                <SentAttachment key={a.id} attachment={a} load={props.loadAttachment} />
              ))}
            </div>
          ) : null}
          {item.text && (notice ? <WatchedNotice notice={notice} names={props.names ?? {}} /> : <UserBubble text={item.text} />)}
          {!notice && item.at != null && <span className="msg-time bubble-time">{hourOf(item.at)}</span>}
        </div>
      );
    }
    case "note":
      return (
        <div className="note">
          {item.text}
          {props.link && (
            <button type="button" className="btn-text note-link" onClick={() => props.onOpen(props.link!)}>
              Open session
            </button>
          )}
        </div>
      );
    case "assistant":
      if (props.mate) {
        return (
          <div className="mate-bubble">
            <Markdown text={item.text} quotable names={props.names} />
          </div>
        );
      }
      return <Markdown text={item.text} quotable names={props.names} />;
    case "tool":
    case "reasoning":
      return <StepRow entry={item} />;
    case "turn":
    case "artifact":
      return null;
    case "diff":
      return (
        <>
          {item.files.map((f, i) => (
            <FileDiff key={i} file={f} />
          ))}
        </>
      );
    case "approval":
      return <ApprovalCard item={item} onDecide={onDecide} asker={props.asker} />;
    case "connector":
    case "design":
      return null;
    case "error":
      return <div className="error-line">{item.message}</div>;
    case "queued":
      return props.queued ? (
        <QueueNotice reason={item.reason} starting={props.starting} onStart={props.onStart} />
      ) : (
        <div className="queued-line">Was queued: {item.reason}.</div>
      );
  }
}

function DiffLines({ diff }: { diff: string }) {
  const lines = diff.replace(/\n$/, "").split("\n");
  return (
    <pre className="diff">
      {lines.map((line, i) => {
        const cls = line.startsWith("@@") ? "hunk" : line.startsWith("+") ? "add" : line.startsWith("-") ? "del" : "ctx";
        return (
          <span key={i} className={`dl ${cls}`}>
            {line || " "}
          </span>
        );
      })}
    </pre>
  );
}

function FileDiff({ file }: { file: ChangedFile }) {
  return (
    <div className="card">
      <div className="card-head">
        <code>{file.path}</code>
      </div>
      {file.diff ? <DiffLines diff={file.diff} /> : <div className="muted small pad">No text diff.</div>}
    </div>
  );
}

function WorkPane({
  shown,
  connected,
  actions,
  meta,
  state,
  items,
  closeButton,
  onClose,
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
  closeButton: RefObject<HTMLButtonElement | null>;
  onClose(): void;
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
  const [artifactW, setArtifactW] = useWidth("yard.artifactPaneWidth", 780);
  const [tab, setTab] = useState<"terminal" | "agents" | "procs" | "file" | "artifact">(artifact ? "artifact" : "terminal");
  const maxWidth = Math.max(300, window.innerWidth - 640);
  const width = Math.min(tab === "artifact" ? artifactW : paneW, maxWidth);
  const artifactButton = useRef<HTMLButtonElement>(null);
  const artifactId = artifact?.id;
  useEffect(() => {
    if (artifactId) {
      setTab("artifact");
      requestAnimationFrame(() => artifactButton.current?.focus({ preventScroll: true }));
    } else {
      setTab((value) => (value === "artifact" ? (file ? "file" : "terminal") : value));
    }
  }, [artifactId, artifactNonce]);
  const chooseTab = (value: typeof tab) => {
    if (expanded && value !== "artifact") onExpand();
    setTab(value);
  };
  useEffect(() => {
    if (file) setTab("file");
    else setTab((t) => (t === "file" ? "terminal" : t));
  }, [file?.path, file?.nonce]);
  const [terminalUsed, setTerminalUsed] = useState(shown && !artifactOnly && !artifact);
  const agents = useMemo(() => (tab === "agents" ? sessionSubagents(items) : []), [tab, items]);
  useEffect(() => {
    if (shown && tab === "terminal" && !artifactOnly) setTerminalUsed(true);
  }, [shown, tab, artifactOnly]);
  return (
    <section id="session-workspace" className="pane" aria-label="Workspace" hidden={!shown} style={{ "--pane-w": `${width}px` } as CSSProperties}>
      <Resizer
        width={width}
        min={300}
        max={maxWidth}
        initial={tab === "artifact" ? 780 : PANE_W}
        dir={-1}
        cssVar="--pane-w"
        label="Resize the workspace pane"
        onWidth={tab === "artifact" ? setArtifactW : setPaneW}
      />
      <header className="bar tabs workspace-tabs">
        <button type="button" ref={closeButton} className="btn-icon workspace-close" aria-label="Back to conversation" onClick={onClose}>
          <Icon d={CLOSE} />
        </button>
        {!artifactOnly && (
          <>
            <button
              type="button"
              className={`tab ${tab === "terminal" ? "active" : ""}`}
              aria-pressed={tab === "terminal"}
              onClick={() => chooseTab("terminal")}
            >
              Terminal
            </button>
            <button type="button" className={`tab ${tab === "agents" ? "active" : ""}`} aria-pressed={tab === "agents"} onClick={() => chooseTab("agents")}>
              Subagents
            </button>
            <button type="button" className={`tab ${tab === "procs" ? "active" : ""}`} aria-pressed={tab === "procs"} onClick={() => chooseTab("procs")}>
              Processes
            </button>
            {file && (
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
          </>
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
              <Icon d="M6 4v12a3 3 0 0 0 3 3h8M6 10h11M19 8a2 2 0 1 0 0 4 2 2 0 1 0 0-4M19 17a2 2 0 1 0 0 4 2 2 0 1 0 0-4" size={20} />
              <p>No subagents in this session.</p>
            </div>
          )}
        </section>
      )}
      {shown && tab === "procs" && <ProcPane meta={meta} state={state} actions={actions} visible />}
      {file && tab === "file" && (
        <FileView sessionId={meta.id} path={file.path} nonce={file.nonce} home={homeOn(state, hostOf(meta))} actions={actions} onOpen={onOpenFile} />
      )}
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

const WEB_URL = /https?:\/\/(?:[^\s<>()[\]{}"`']|\([^\s<>()]*\))+/;
const INLINE = new RegExp(`(${[/\[`?[^\]`]+`?\]\([^)]+\)/.source, /`[^`]+`/.source, /\*\*[^*]+\*\*/.source, PR_URL_SOURCE, WEB_URL.source].join("|")})`, "gi");

function FileLink({ path, label }: { path: string; label: string }) {
  const open = useContext(FileLinks);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) return <code>{label}</code>;
  return (
    <>
      <button
        type="button"
        className="file-link"
        title={`Open ${path}`}
        aria-busy={busy || undefined}
        onClick={async () => {
          if (busy) return;
          setBusy(true);
          setError(null);
          setError(await open(path));
          setBusy(false);
        }}
      >
        <Icon d={FILE} size={12} />
        {label}
      </button>
      {error && (
        <span className="file-link-error" role="alert">
          {error}
        </span>
      )}
    </>
  );
}

function webHref(raw: string): string | null {
  if (!/^https?:\/\/[^\s\\]+$/i.test(raw)) return null;
  try {
    const url = new URL(raw);
    return url.username || url.password ? null : url.href;
  } catch {
    return null;
  }
}

function mentions(text: string, names: Record<string, string>): ReactNode[] {
  return mentionParts(text).map((part, i) =>
    "text" in part ? (
      <Fragment key={i}>{part.text}</Fragment>
    ) : (
      <span key={i} className="slack-mention" title={names[part.id] ? undefined : `A Slack member (${part.id})`}>
        {`@${mentionName(part.id, part.label, names)}`}
      </span>
    ),
  );
}

function inline(text: string, names?: Record<string, string>): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    if (i % 2 === 0) return names ? mentions(part, names) : part;
    const link = part.match(/^\[`?([^\]`]+)`?\]\(([^)]+)\)$/);
    const destination = link?.[2] ?? part.replace(/[.,;:!?]+$/, "");
    const href = webHref(destination);
    if (href) {
      const pull = prLink(href);
      const label = link?.[1] ?? (pull ? shortLabel(pull) : destination);
      return (
        <Fragment key={i}>
          {pull ? (
            <PrLink href={href}>{label}</PrLink>
          ) : (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {label}
            </a>
          )}
          {!link && part.slice(destination.length)}
        </Fragment>
      );
    }
    const file = link && fileTarget(link[2]);
    if (file) return <FileLink key={i} path={file} label={link[1]} />;
    if (link) return <code key={i}>{link[1]}</code>;
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) return <code key={i}>{part.slice(1, -1)}</code>;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return <strong key={i}>{inline(part.slice(2, -2), names)}</strong>;
    return part;
  });
}

function MdTableView({ table }: { table: MdTable }) {
  const cls = (k: number) => (table.align[k] ? `align-${table.align[k]}` : undefined);
  return (
    <div className="md-table">
      <table>
        <thead>
          <tr>
            {table.header.map((c, k) => (
              <th key={k} className={cls(k)}>
                {inline(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, r) => (
            <tr key={r}>
              {row.map((c, k) => (
                <td key={k} className={cls(k)}>
                  {inline(c)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Markdown({ text, quotable, names }: { text: string; quotable?: boolean; names?: Record<string, string> }) {
  const blocks = fencedBlocks(text);
  return (
    <div className="prose" data-quotable={quotable ? "" : undefined}>
      {blocks.map((block, i) => {
        if (block.kind === "code") {
          if (block.language === "mermaid") return <MermaidDiagram key={i} source={block.body} complete={block.complete} />;
          return <CopyBlock key={i} text={block.body} className="code" label="Copy code" />;
        }
        return block.text
          .split(/\n{2,}/)
          .filter((p) => p.trim())
          .map((para, j) => {
            const lines = para.replace(/^\n+|\n+$/g, "").split("\n");
            return blockSegments(lines).map((seg, s) => {
              const key = `${i}-${j}-${s}`;
              switch (seg.kind) {
                case "table":
                  return <MdTableView key={key} table={seg.table} />;
                case "heading":
                  return (
                    <h3 key={key} data-level={seg.level}>
                      {inline(seg.text, names)}
                    </h3>
                  );
                case "quote":
                  return (
                    <blockquote key={key}>
                      {seg.lines.map((l, k) => (
                        <span key={k}>
                          {k > 0 && <br />}
                          {inline(l, names)}
                        </span>
                      ))}
                    </blockquote>
                  );
                case "ul":
                case "ol": {
                  const List = seg.kind;
                  return (
                    <List key={key} start={seg.kind === "ol" ? seg.start : undefined}>
                      {seg.items.map((item, k) => (
                        <li key={k}>{inline(item, names)}</li>
                      ))}
                    </List>
                  );
                }
                default:
                  return (
                    <p key={key}>
                      {seg.lines.map((l, k) => (
                        <span key={k}>
                          {k > 0 && <br />}
                          {inline(l, names)}
                        </span>
                      ))}
                    </p>
                  );
              }
            });
          });
      })}
    </div>
  );
}

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return <div className="muted small">Collecting CPU history.</div>;
  const points = values.map((v, i) => `${((i / (values.length - 1)) * 300).toFixed(1)},${(35 - (Math.min(100, v) / 100) * 34).toFixed(1)}`).join(" ");
  return (
    <svg role="img" aria-label="CPU over the last hour" viewBox="0 0 300 36" preserveAspectRatio="none" className="spark">
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

const gbLimit = (bytes: number) => String(Number((bytes / 1024 ** 3).toFixed(1)));

function QueuePolicy({ host }: { host: Host }) {
  const limits = host.limits;
  if (!limits) return null;
  const cpu = limits.cpuBusyPercent == null ? `load is above ${host.cores}` : `CPU is at least ${limits.cpuBusyPercent}% busy`;
  return (
    <p className="muted small">
      {limits.forced
        ? "New sessions are queued: pressure is forced on (YARD_FORCE_PRESSURE=1)."
        : limits.minFreeBytes > 0
          ? `New sessions are queued while ${cpu} or less than ${gbLimit(limits.minFreeBytes)} GB of memory is free.`
          : `New sessions are queued while ${cpu}.`}
    </p>
  );
}

type HostState = "ok" | "busy" | "down" | "connecting";
function hostState(state: State, id: string): HostState {
  const entry = state.hosts.find((h) => h.id === id);
  if (id !== "local" && !hostOnline(state, id)) return entry?.status === "connecting" ? "connecting" : "down";
  const stats = state.host[id];
  return stats && hostPressure(stats) ? "busy" : "ok";
}
const HOST_STATE_LABEL: Record<HostState, string> = { ok: "Healthy", busy: "Under pressure", down: "Offline", connecting: "Connecting" };

function explainHostError(entry: HostEntry): { title: string; hint?: ReactNode; install?: boolean } {
  const err = entry.error ?? "";
  const dest = entry.destination ?? "";
  const machine = dest.replace(/^.*@/, "");
  if (/Connection lost/i.test(err)) return { title: "Connection lost. Reconnecting…" };
  if (entry.kind === "ssh" && entry.noDaemon)
    return {
      title: `SSH works, but Crew isn't running on ${machine} yet.`,
      hint: "Install it from here: it downloads Crew for that machine and runs it as a service in your user account. Nothing else on the machine changes.",
      install: true,
    };
  if (entry.kind === "ssh") {
    if (/Could not resolve hostname/i.test(err))
      return { title: `Can't find ${machine}.`, hint: "Check the name. A Tailscale machine also answers to its full name, like box.tailnet.ts.net." };
    if (/Permission denied/i.test(err))
      return {
        title: "SSH refused the login.",
        hint: (
          <>
            Make <code>ssh {dest}</code> work in Terminal without a password prompt (a key or Tailscale SSH), then wait for the retry.
          </>
        ),
      };
    if (/Host key verification failed/i.test(err))
      return {
        title: "The host key is not trusted yet.",
        hint: (
          <>
            Run <code>ssh {dest}</code> once in Terminal and accept the key.
          </>
        ),
      };
    if (/timed out|No route to host|Network is unreachable/i.test(err) && !/os error/i.test(err))
      return { title: `Can't reach ${machine}.`, hint: "Is it on, and on the same network or tailnet?" };
  }
  return { title: err || "Not connected." };
}

function EngineNotice({
  state,
  host,
  engine,
  account = DEFAULT_ACCOUNT,
  onLogin,
}: {
  state: State;
  host: string;
  engine: Engine;
  account?: string;
  onLogin(): void;
}) {
  const st = account === DEFAULT_ACCOUNT ? state.engines[host]?.[engine] : state.engines[host]?.accounts?.[account];
  if (!st || (st.installed && st.loggedIn !== false)) return null;
  const machine = hostName(state, host);
  const which = account === DEFAULT_ACCOUNT ? ENGINE_LABEL[engine] : `${ENGINE_LABEL[engine]} (${accountName(accountsOn(state, host), engine, account)})`;
  return (
    <div className="engine-notice" role="status">
      <span className="dot host-dot-busy" aria-hidden="true" />
      {st.installed ? (
        <>
          <span className="engine-notice-text">
            {which} isn't logged in on {machine}.
          </span>
          <span className="spacer" />
          <button type="button" className="btn-primary" onClick={onLogin}>
            Log in
          </button>
        </>
      ) : (
        <span className="engine-notice-text">
          {ENGINE_LABEL[engine]} isn't installed on {machine}. Install it there with <code>{ENGINE_INSTALL[engine]}</code>.
        </span>
      )}
    </div>
  );
}

function LoginDialog(props: { state: State; actions: Actions; host: string; engine: Engine; account?: string; onClose(): void }) {
  const { state, actions, host, engine, onClose } = props;
  const account = props.account ?? DEFAULT_ACCOUNT;
  const which = account === DEFAULT_ACCOUNT ? ENGINE_LABEL[engine] : `${ENGINE_LABEL[engine]} (${accountName(accountsOn(state, host), engine, account)})`;
  const current = state.logins[loginKey(host, engine, account)];
  const before = useRef(current);
  const login = current === before.current ? undefined : current;
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [checkedFrom, setCheckedFrom] = useState<LoginState | undefined>();
  const machine = hostName(state, host);
  const finished = login?.state === "done";
  useEffect(() => {
    actions.login(host, engine, account);
  }, []);
  useEffect(() => {
    if (!finished) return;
    const timer = setTimeout(onClose, 1500);
    return () => clearTimeout(timer);
  }, [finished]);
  const close = () => {
    if (!finished && login?.state !== "failed") actions.loginCancel(host, engine, account);
    onClose();
  };
  useEscape(true, close);
  const retry = () => {
    before.current = state.logins[loginKey(host, engine, account)];
    setCode("");
    actions.login(host, engine, account);
  };
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  };

  let body: ReactNode;
  if (!login || login.state === "starting" || login.state === "cancelled") {
    body = <p className="muted">Starting the login on {machine}…</p>;
  } else if (login.state === "terminal") {
    body = (
      <>
        <p>
          {engine === "antigravity"
            ? `Run this in a terminal on ${machine} and sign in with Google:`
            : `Run this in a terminal on ${machine}, then choose Log in with Google:`}
        </p>
        <div className="login-code login-command">
          <code>{login.command}</code>
          <button type="button" className="btn" onClick={() => copy(login.command ?? ENGINE_LOGIN[engine])}>
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        {login.instructions && <p className="muted small">{login.instructions}</p>}
        <p className="muted small">
          {engine === "antigravity" ? "Antigravity CLI" : "Gemini CLI"} keeps the login on that machine. After signing in, check it here.
        </p>
        {checkedFrom && checkedFrom !== login && (
          <p className="small warn" role="status">
            Still not logged in on {machine}. Finish signing in there, then check again.
          </p>
        )}
        <button
          type="button"
          className="btn-primary"
          onClick={() => {
            setCheckedFrom(login);
            actions.login(host, engine, account);
          }}
        >
          Check login
        </button>
      </>
    );
  } else if (login.state === "providers") {
    body = <ProviderPicker providers={login.providers ?? []} onPick={(provider, method) => actions.loginChoose(host, provider, method, account)} />;
  } else if (login.state === "key") {
    body = (
      <form
        className="login-key"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.trim()) actions.loginCode(host, engine, code.trim(), account);
        }}
      >
        <label className="muted small" htmlFor="login-key">
          {login.label || "API key"} for {login.provider}. OpenCode keeps it in its own files on {machine}; Crew does not.
        </label>
        <div className="login-code">
          <input
            id="login-key"
            autoFocus
            type="password"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Paste the key"
            spellCheck={false}
            autoComplete="off"
          />
          <button className="btn-primary" type="submit" disabled={!code.trim()}>
            Save
          </button>
        </div>
      </form>
    );
  } else if (login.state === "checking" && engine === "opencode") {
    body = <p className="muted">Checking with OpenCode on {machine}…</p>;
  } else if (login.state === "code") {
    body = (
      <>
        <ol className="login-steps">
          <li>
            Open{" "}
            <a href={login.url} target="_blank" rel="noreferrer">
              {login.url}
            </a>{" "}
            {engine === "opencode"
              ? `and sign in to ${login.provider ?? "the provider"}.`
              : `and sign in with your ${ENGINE_ACCOUNT[engine] ?? ENGINE_NAME[engine]} account.`}
          </li>
          {login.code ? <li>Enter this code:</li> : login.instructions ? <li>{login.instructions}</li> : null}
        </ol>
        {login.code && (
          <div className="login-code">
            <code>{login.code}</code>
            <button type="button" className="btn" onClick={() => copy(login.code ?? "")}>
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        )}
        <p className="muted small">
          {engine === "codex"
            ? "This closes by itself once you've entered the code. It expires after 15 minutes."
            : "This closes by itself once you've signed in."}
        </p>
      </>
    );
  } else if (login.state === "url" || login.state === "checking") {
    const checking = login.state === "checking";
    body = (
      <>
        <ol className="login-steps">
          <li>
            <a className="btn-primary login-open" href={login.url} target="_blank" rel="noreferrer">
              Open the sign-in page
            </a>
          </li>
          <li>
            {engine === "opencode"
              ? login.instructions || "Sign in and copy the code the page shows."
              : "Sign in with your Claude account and copy the code it shows."}
          </li>
          <li>Paste it here:</li>
        </ol>
        <form
          className="login-code"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.trim()) actions.loginCode(host, engine, code.trim(), account);
          }}
        >
          <input
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Code from the sign-in page"
            spellCheck={false}
            autoComplete="off"
            disabled={checking}
            aria-label="Code from the sign-in page"
          />
          <button className="btn-primary" type="submit" disabled={checking || !code.trim()}>
            {checking ? "Checking…" : "Log in"}
          </button>
        </form>
      </>
    );
  } else if (login.state === "done") {
    body = (
      <p className="login-done">
        <Icon d={CHECK} /> {engine === "opencode" ? `OpenCode can use the provider on ${machine}.` : `${which} is logged in on ${machine}.`}
      </p>
    );
  } else {
    body = (
      <>
        <p className="bad">{login.error || "The login did not finish."}</p>
        <div className="row">
          <button type="button" className="btn-primary" onClick={retry}>
            Try again
          </button>
        </div>
      </>
    );
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={`Log in to ${which}`}>
        <header className="modal-head">
          <h2>
            Log in to {which} on {machine}
          </h2>
          <span className="spacer" />
          <button type="button" className="btn-icon" aria-label="Close" onClick={close}>
            <Icon d={CLOSE} size={14} />
          </button>
        </header>
        {body}
      </div>
    </div>
  );
}

function ProviderPicker({ providers, onPick }: { providers: LoginProvider[]; onPick(provider: string, method: number): void }) {
  const [filter, setFilter] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = providers.filter((p) => words.every((w) => `${p.name} ${p.id}`.toLowerCase().includes(w))).slice(0, 80);
  const pick = (p: LoginProvider) => (p.methods.length === 1 ? onPick(p.id, p.methods[0].index) : setOpen(open === p.id ? null : p.id));
  return (
    <>
      <p className="muted small">Pick a provider for OpenCode to use. Its key or sign-in stays in OpenCode's own files.</p>
      <input
        className="import-filter provider-filter"
        autoFocus
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder="Filter providers"
        aria-label="Filter providers"
        spellCheck={false}
      />
      {rows.length === 0 ? (
        <p className="muted">No provider matches.</p>
      ) : (
        <ul className="provider-list">
          {rows.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="picker-item provider-row"
                aria-expanded={p.methods.length > 1 ? open === p.id : undefined}
                onClick={() => pick(p)}
              >
                <span>{p.name}</span>
                <span className="muted small">{p.connected ? "added" : p.methods.length > 1 ? `${p.methods.length} ways in` : p.methods[0]?.label}</span>
              </button>
              {open === p.id && (
                <div className="provider-methods">
                  {p.methods.map((m) => (
                    <button type="button" key={m.index} className="btn" onClick={() => onPick(p.id, m.index)}>
                      {m.label}
                    </button>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

const RECENT_MS = 10 * 60_000;

function ago(ms: number): string {
  const min = Math.round((Date.now() - ms) / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h ago`;
  if (min < 30 * 24 * 60) return `${Math.round(min / 1440)} d ago`;
  return new Date(ms).toLocaleDateString();
}

function ImportDialog({ state, actions, onClose }: { state: State; actions: Actions; onClose(): void }) {
  const [host, setHost] = useState("local");
  const [filter, setFilter] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const list = state.claudeSessions[host];
  const machine = hostName(state, host);
  const close = () => {
    actions.clearImportError();
    onClose();
  };
  useEscape(true, close);
  useEffect(() => {
    actions.clearImportError();
    setPending(null);
    actions.listClaudeSessions(host);
  }, [host]);
  const opened = state.route.page === "session" ? state.route.id : null;
  const first = useRef(opened);
  useEffect(() => {
    if (pending && opened && opened !== first.current) onClose();
  }, [opened]);
  useEffect(() => {
    if (state.importError) setPending(null);
  }, [state.importError]);
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = (list?.sessions ?? []).filter((s) => words.every((w) => `${s.title} ${s.cwd ?? ""} ${s.gitBranch ?? ""}`.toLowerCase().includes(w)));
  const open = (id: string) => {
    actions.go({ page: "session", id: host === "local" ? id : `${host}~${id}` });
    close();
  };
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal import-modal" role="dialog" aria-modal="true" aria-label="Import from Claude Code">
        <header className="modal-head">
          <h2>Import from Claude Code</h2>
          <span className="spacer" />
          <button type="button" className="btn-icon" aria-label="Close" onClick={close}>
            <Icon d={CLOSE} size={14} />
          </button>
        </header>
        <p className="muted small">
          Sessions you ran with Claude Code on {machine}. An imported session opens in its own folder and its next message continues that conversation.
        </p>
        <div className="row">
          {state.hosts.length > 0 && (
            <HostPicker
              state={state}
              value={host}
              onChange={setHost}
              onAddHost={() => {
                actions.go({ page: "hosts" });
                close();
              }}
            />
          )}
          <input
            className="import-filter"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter by title, folder or branch"
            aria-label="Filter sessions"
            spellCheck={false}
            autoFocus
          />
        </div>
        {state.importError && <p className="bad">{state.importError}</p>}
        {list?.error && <p className="bad">{list.error}</p>}
        {!list && <p className="muted">Loading Claude Code sessions…</p>}
        {list && !list.error && rows.length === 0 && (
          <p className="muted">{list.sessions.length ? "No session matches." : `No Claude Code sessions on ${machine}.`}</p>
        )}
        {rows.length > 0 && (
          <ul className="import-list">
            {rows.map((s) => (
              <li key={s.sessionId} className="import-row">
                <div className="import-text">
                  <div className="import-title">{s.title}</div>
                  <div className="muted small import-meta">
                    <span className="import-where">
                      {s.cwd ? tilde(s.cwd, homeOn(state, host)) : "unknown folder"}
                      {s.gitBranch ? ` · ${s.gitBranch}` : ""}
                    </span>
                    <span className="import-when">{` · ${ago(s.lastModified)}`}</span>
                  </div>
                  {!s.importedAs && Date.now() - s.lastModified < RECENT_MS && (
                    <div className="warn small">Used in the last 10 minutes: if it is still open in Claude Code, close it there first.</div>
                  )}
                </div>
                {s.importedAs ? (
                  <button type="button" className="btn" aria-label={`Open ${s.title}`} onClick={() => open(s.importedAs!)}>
                    Open
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn"
                    aria-label={`Import ${s.title}`}
                    disabled={pending !== null}
                    onClick={() => {
                      setPending(s.sessionId);
                      actions.importClaudeSession(host, s.sessionId);
                    }}
                  >
                    {pending === s.sessionId ? "Importing…" : "Import"}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>,
    document.body,
  );
}

interface AccountActions {
  login(engine: Engine, account: string): void;
  add(engine: Engine, name: string): void;
  remove(id: string): void;
}

function HostSummary({ state, id, selected, onSelect }: { state: State; id: string; selected: boolean; onSelect(): void }) {
  const status = hostState(state, id);
  const h = status === "down" || status === "connecting" ? undefined : state.host[id];
  const entry = state.hosts.find((h) => h.id === id);
  const where = entry ? (entry.kind === "ssh" ? entry.destination : entry.url) : "This machine";
  return (
    <button type="button" className="btn-quiet host-summary" aria-label={`Select ${hostName(state, id)}`} aria-pressed={selected} onClick={onSelect}>
      <span className="host-summary-identity">
        <span className="host-summary-name">
          <span className={`dot host-dot-${status}`} />
          <strong>{hostName(state, id)}</strong>
          {entry && <Cloud size={13} />}
        </span>
        <span className="muted small">{where}</span>
        <span className={`small host-state-${status}`}>{!h && status === "ok" ? "Waiting for stats…" : HOST_STATE_LABEL[status]}</span>
      </span>
      {(
        [
          ["CPU", h ? pct(h.cpu) : "—"],
          ["Memory", h ? `${gb(h.memUsed)} GB` : "—"],
          ["Disk", h ? `${gb(h.diskUsed)} GB` : "—"],
        ] as const
      ).map(([label, value]) => (
        <span key={label} className="host-summary-metric">
          <span className="muted small">{label}</span>
          <strong>{value}</strong>
        </span>
      ))}
      <Icon d={CHEVRON_RIGHT} size={13} />
    </button>
  );
}

function HostInspector({
  state,
  actions,
  id,
  onLogin,
  accountActions,
  initialTab = "sessions",
}: {
  state: State;
  actions: Actions;
  id: string;
  initialTab?: "sessions" | "engines" | "system";
  onLogin(engine: Engine): void;
  accountActions: AccountActions;
}) {
  const [tab, setTab] = useState<"sessions" | "engines" | "system">(initialTab);
  const entry = state.hosts.find((h) => h.id === id);
  const status = hostState(state, id);
  const host = status === "down" || status === "connecting" ? undefined : state.host[id];
  const sessions = Object.values(state.sessions).filter((s) => hostOf(s) === id);
  const active = sessions.filter(
    (s) => s.status === "running" || s.status === "needs_approval" || s.status === "queued" || host?.sessions?.some((u) => u.id === s.id),
  );
  const install = state.installs[id];
  const problem = entry && status === "down" ? explainHostError(entry) : null;
  const name = hostName(state, id);
  const engines = hostOnline(state, id) ? state.engines[id] : undefined;
  const count = active.length;
  return (
    <section className="host-inspector" aria-label={`${name} details`}>
      <div className="host-inspector-heading">
        <h2>{name}</h2>
        {entry && <Cloud size={13} />}
        <span className="spacer" />
        <span className={`small host-state-${status}`}>{HOST_STATE_LABEL[status]}</span>
      </div>
      {install && (install.running || !install.ok || status !== "ok") && <InstallLog install={install} machine={name} />}
      {problem && !install?.running && (
        <div className="host-problem">
          <strong>{problem.title}</strong>
          {problem.hint && <p className="muted small">{problem.hint}</p>}
          {problem.install && entry?.kind === "ssh" && (
            <button type="button" className="btn" onClick={() => actions.installHost(id)}>
              Install Crew on {name}
            </button>
          )}
          {entry?.error && problem.title !== entry.error && (
            <details>
              <summary>Details</summary>
              <code>{entry.error}</code>
            </details>
          )}
        </div>
      )}
      {status === "connecting" && <p className="muted">Opening the SSH tunnel…</p>}
      <div className="focused-tabs" role="tablist" aria-label="Host details">
        {(
          [
            ["sessions", `Sessions${count ? ` · ${count}` : ""}`],
            ["engines", "Engine logins"],
            ["system", "System"],
          ] as const
        ).map(([key, label]) => (
          <button
            type="button"
            className="tab"
            key={key}
            id={`host-tab-${key}`}
            role="tab"
            aria-selected={tab === key}
            aria-controls="host-panel"
            onClick={() => setTab(key)}
            onKeyDown={(e) => {
              const keys = ["sessions", "engines", "system"] as const;
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
              e.preventDefault();
              const next = e.key === "Home" ? "sessions" : e.key === "End" ? "system" : keys[(keys.indexOf(key) + (e.key === "ArrowRight" ? 1 : 2)) % 3];
              setTab(next);
              document.getElementById(`host-tab-${next}`)?.focus();
            }}
            tabIndex={tab === key ? 0 : -1}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="host-inspector-panel" id="host-panel" role="tabpanel" aria-labelledby={`host-tab-${tab}`}>
        {tab === "sessions" && (
          <>
            {host ? (
              <SessionRows state={state} actions={actions} sessions={active} empty={`Nothing running on ${name}`} />
            ) : (
              <p className="muted">{hostOnline(state, id) ? "Waiting for session activity…" : "Session activity is available when this host reconnects."}</p>
            )}
            <button type="button" className="btn-text" onClick={() => actions.go({ page: "sessions" })}>
              View all sessions →
            </button>
          </>
        )}
        {tab === "engines" && (
          <>
            {engines ? (
              <Engines
                engines={engines}
                accounts={accountsOn(state, id)}
                accountActions={accountActions}
                errorCount={state.errorCount}
                connected={state.connected && hostOnline(state, id)}
                onLogin={onLogin}
              />
            ) : (
              <p className="muted">{hostOnline(state, id) ? "Checking engine logins…" : "Engine logins are available when this host reconnects."}</p>
            )}
            <button type="button" className="btn-text" onClick={() => actions.go({ page: "subscriptions" })}>
              View subscription usage →
            </button>
          </>
        )}
        {tab === "system" && (
          <>
            <dl className="host-system">
              <div>
                <dt>Connection</dt>
                <dd>{entry ? entry.destination || entry.url : "This machine"}</dd>
              </div>
              <div>
                <dt>Session capacity</dt>
                <dd>{host?.pressure || HOST_STATE_LABEL[status]}</dd>
              </div>
              {host && (
                <div>
                  <dt>Processor</dt>
                  <dd>
                    {host.cores} cores · load {host.load.toFixed(1)}
                  </dd>
                </div>
              )}
              {!!host?.swapTotal && (
                <div>
                  <dt>Swap</dt>
                  <dd>
                    {gb(host.swapUsed ?? 0)} of {gb(host.swapTotal)} GB used
                  </dd>
                </div>
              )}
            </dl>
            {host && (
              <>
                <div className="stat-grid">
                  <Stat
                    label="CPU"
                    value={host.cpu}
                    big={pct(host.cpu)}
                    detail={`load ${host.load.toFixed(1)} of ${host.cores}`}
                    warn={host.load > host.cores}
                  />
                  <Stat
                    label="Memory"
                    value={host.memTotal ? (host.memUsed / host.memTotal) * 100 : 0}
                    big={`${gb(host.memUsed)} GB`}
                    detail={`of ${gb(host.memTotal)} GB`}
                  />
                  <Stat
                    label="Disk"
                    value={host.diskTotal ? (host.diskUsed / host.diskTotal) * 100 : 0}
                    big={`${gb(host.diskUsed)} GB`}
                    detail={`of ${gb(host.diskTotal)} GB`}
                  />
                </div>
                <Sparkline values={host.cpuHistory ?? []} />
                <QueuePolicy host={host} />
                <PressureHistory state={state} actions={actions} id={id} host={host} />
              </>
            )}
            {entry && (
              <RemoveHost
                onConfirm={() => actions.removeHost(id)}
                onUpdate={entry.kind === "ssh" && host && !install?.running ? () => actions.installHost(id) : undefined}
              />
            )}
          </>
        )}
      </div>
    </section>
  );
}

function InstallLog({ install, machine }: { install: State["installs"][string]; machine: string }) {
  const lines = install.lines.filter((l) => !l.startsWith("@@"));
  const failure = install.lines.find((l) => l.startsWith("@@fail "))?.slice(7);
  return (
    <div className="host-problem">
      <div>
        {install.running
          ? `Installing Crew on ${machine}…`
          : install.ok
            ? `Installed. Connecting to ${machine}…`
            : `The install on ${machine} failed${failure ? `: ${failure}` : "."}`}
      </div>
      {lines.length > 0 && (
        <pre className="install-log" aria-live="polite">
          {lines.slice(-8).join("\n")}
        </pre>
      )}
    </div>
  );
}

function Engines(props: {
  engines: EngineStates;
  accounts: AccountEntry[];
  accountActions?: AccountActions;
  errorCount: number;
  connected: boolean;
  onLogin?(engine: Engine): void;
}) {
  const { engines, accounts, accountActions, errorCount, connected, onLogin } = props;
  const [adding, setAdding] = useState<Engine | null>(null);
  return (
    <div className="engines">
      {ENGINES.map((engine) => {
        const st = engines[engine];
        if (!st) return null;
        const ready = st.installed && st.loggedIn === true;
        return (
          <div key={engine} className="engine-block">
            <div className="engine-row">
              <span className="engine-mark">
                <EngineIcon engine={engine} size={18} />
                <span className={`dot ${ready ? "host-dot-ok" : "host-dot-busy"}`} aria-hidden="true" />
              </span>
              <strong>{ENGINE_LABEL[engine]}</strong>
              <span className="muted small">{stateText(st)}</span>
              {!st.installed ? (
                <code className="engine-cmd">{ENGINE_INSTALL[engine]}</code>
              ) : (
                <span className="engine-actions">
                  {(st.loggedIn !== true || addsProviders(engine)) && onLogin && (
                    <button type="button" className="btn engine-login" onClick={() => onLogin(engine)}>
                      {addsProviders(engine) && st.loggedIn === true ? "Add provider" : "Log in"}
                    </button>
                  )}
                  {accountActions && adding !== engine && (
                    <button type="button" className="btn-text engine-add" aria-label={`Add ${ENGINE_LABEL[engine]} account`} onClick={() => setAdding(engine)}>
                      <Icon d={PLUS} size={12} />
                      Add account
                    </button>
                  )}
                </span>
              )}
            </div>
            {accounts
              .filter((a) => a.engine === engine)
              .map((a) => (
                <AccountRow
                  key={a.id}
                  account={a}
                  state={engines.accounts?.[a.id]}
                  onLogin={accountActions ? () => accountActions.login(engine, a.id) : undefined}
                  onRemove={accountActions ? () => accountActions.remove(a.id) : undefined}
                />
              ))}
            {adding === engine && accountActions && (
              <AddAccount
                engine={engine}
                accountIds={accounts.map((a) => a.id)}
                errorCount={errorCount}
                connected={connected}
                onAdd={(name) => accountActions.add(engine, name)}
                onDone={() => setAdding(null)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

function AccountRow({ account, state: st, onLogin, onRemove }: { account: AccountEntry; state?: EngineState; onLogin?(): void; onRemove?(): void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(timer);
  }, [armed]);
  const ready = st?.installed && st.loggedIn === true;
  return (
    <div className="account-row">
      <span className={`dot ${ready ? "host-dot-ok" : "host-dot-busy"}`} aria-hidden="true" />
      <span className="account-name">{account.name}</span>
      <span className="muted small">{st ? stateText(st) : "checking…"}</span>
      <span className="account-actions">
        {st?.installed && (st.loggedIn !== true || addsProviders(account.engine)) && onLogin && (
          <button type="button" className="btn engine-login" aria-label={`Log in ${account.name}`} onClick={onLogin}>
            {addsProviders(account.engine) && st.loggedIn === true ? "Add provider" : "Log in"}
          </button>
        )}
        {onRemove && (
          <button
            type="button"
            className="btn-text account-remove"
            aria-label={`Remove ${account.name}`}
            title="Deletes the account's login on this host"
            onClick={(e) => {
              if (armed && e.detail >= 2) return;
              setArmed(!armed);
              if (armed) onRemove();
            }}
          >
            {armed ? "Click again to remove" : "Remove"}
          </button>
        )}
      </span>
    </div>
  );
}

function AddAccount(props: { engine: Engine; accountIds: string[]; errorCount: number; connected: boolean; onAdd(name: string): void; onDone(): void }) {
  const { accountIds, errorCount, connected, onAdd, onDone } = props;
  const [name, setName] = useState("");
  const [sent, setSent] = useState<string[] | null>(null);
  const errors = useRef(errorCount);
  useEffect(() => {
    if (sent && errorCount !== errors.current) setSent(null);
  }, [errorCount]);
  useEffect(() => setSent(null), [connected]);
  useEffect(() => {
    if (sent && accountIds.some((id) => !sent.includes(id))) onDone();
  }, [sent, accountIds]);
  return (
    <form
      className="account-add"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim() || sent) return;
        errors.current = errorCount;
        setSent(accountIds);
        onAdd(name.trim());
      }}
    >
      <input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={`Name, such as Work`}
        maxLength={40}
        spellCheck={false}
        autoComplete="off"
        aria-label="Account name"
        onKeyDown={(e) => e.key === "Escape" && onDone()}
      />
      <button className="btn-primary" type="submit" disabled={!name.trim() || !!sent}>
        Add
      </button>
      <button className="btn-text" type="button" onClick={onDone}>
        Cancel
      </button>
    </form>
  );
}

function Stat({ label, value, big, detail, warn }: { label: string; value: number; big: string; detail: string; warn?: boolean }) {
  return (
    <div className={`stat ${warn ? "warn" : ""}`}>
      <span className="muted small">{label}</span>
      <span className="stat-big">{big}</span>
      <div className="bar-track" aria-hidden="true">
        <div className="bar-fill" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      </div>
      <span className="muted small">{detail}</span>
    </div>
  );
}

function RemoveHost({ onConfirm, onUpdate }: { onConfirm(): void; onUpdate?(): void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(timer);
  }, [armed]);
  return (
    <div className="host-foot">
      <button type="button" className="btn-text" onClick={(e) => (!armed ? setArmed(true) : e.detail < 2 && onConfirm())}>
        {armed ? "Click again to remove" : "Remove host"}
      </button>
      {armed && <span className="muted small">Its sessions keep running there.</span>}
      {onUpdate && !armed && (
        <button type="button" className="btn-text" onClick={onUpdate} title="Install the latest Crew there and restart it">
          Update Crew
        </button>
      )}
    </div>
  );
}

function AddHost(props: { actions: Actions; hosts: HostEntry[]; errorCount: number; connected: boolean; onDone(): void }) {
  const { actions, hosts, errorCount, connected, onDone } = props;
  const [destination, setDestination] = useState("");
  const [name, setName] = useState("");
  const [port, setPort] = useState("47717");
  const [more, setMore] = useState(false);
  const [direct, setDirect] = useState(false);
  const [url, setUrl] = useState("");
  const [sent, setSent] = useState<string[] | null>(null);
  useEffect(() => setSent(null), [errorCount, connected]);
  useEffect(() => {
    if (sent && hosts.some((h) => !sent.includes(h.id))) onDone();
  }, [sent, hosts]);
  const finalName = (name.trim() || (direct ? "" : nameFromDestination(destination))).trim();
  const tooLong = Array.from(finalName).length > HOST_NAME_LIMIT;
  useEffect(() => {
    if (tooLong) setMore(true);
  }, [tooLong]);
  const nameNote = useId();
  const ready = finalName && !tooLong && (direct ? url.trim() : destination.trim());
  const submit = () => {
    if (!ready || sent) return;
    actions.addHost(
      direct
        ? { name: finalName, kind: "direct", url: url.trim() }
        : { name: finalName, kind: "ssh", destination: destination.trim(), remotePort: Number(port) || 47717 },
    );
    setSent(hosts.map((h) => h.id));
  };
  return (
    <section className="host-card add-host" aria-label="Add host">
      <h2>Add a host</h2>
      <div className="muted small">
        Run sessions on another machine you can <code>ssh</code> into without a password. If Crew isn't there yet, you can install it from here next.
      </div>
      {!direct && (
        <input
          className="field"
          autoFocus
          type="text"
          placeholder="user@machine"
          aria-label="SSH destination"
          value={destination}
          onChange={(e) => setDestination(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          spellCheck={false}
        />
      )}
      {more && (
        <div className="form-grid">
          <label htmlFor="host-name">Name</label>
          <input
            id="host-name"
            type="text"
            placeholder={nameFromDestination(destination) || "devbox"}
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={tooLong || undefined}
            aria-describedby={tooLong ? nameNote : undefined}
            spellCheck={false}
          />
          {tooLong && (
            <>
              <span />
              <span id={nameNote} className="bad small">
                {name.trim() ? "" : "The name from the destination is too long. "}Use {HOST_NAME_LIMIT} characters or fewer.
              </span>
            </>
          )}
          {direct ? (
            <>
              <label htmlFor="host-url">URL</label>
              <input id="host-url" type="text" placeholder="ws://127.0.0.1:47726/ws" value={url} onChange={(e) => setUrl(e.target.value)} spellCheck={false} />
            </>
          ) : (
            <>
              <label htmlFor="host-port">Remote port</label>
              <input id="host-port" type="text" inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, ""))} />
            </>
          )}
          <span />
          <label className="check small">
            <input type="checkbox" checked={direct} onChange={(e) => setDirect(e.target.checked)} />
            Direct WebSocket URL, for testing
          </label>
        </div>
      )}
      <div className="row add-host-actions">
        <button type="button" className="btn-primary" disabled={!ready || !!sent} onClick={submit}>
          Add {finalName || "host"}
        </button>
        <button type="button" className="btn-text" onClick={onDone}>
          Cancel
        </button>
        <span className="spacer" />
        {!more && (
          <button type="button" className="btn-text" onClick={() => setMore(true)}>
            Options
          </button>
        )}
      </div>
    </section>
  );
}

function Hosts({ state, actions }: { state: State; actions: Actions }) {
  const [adding, setAdding] = useState(false);
  const route = state.route.page === "hosts" ? state.route : null;
  const [selected, setSelected] = useState(route?.host ?? "local");
  const id = selected === "local" || state.hosts.some((h) => h.id === selected) ? selected : "local";
  const [login, setLogin] = useState<{ host: string; engine: Engine; account?: string } | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const [reveal, setReveal] = useState(0);
  useEffect(() => {
    if (!reveal) return;
    const heading = page.current?.querySelector<HTMLElement>(".host-inspector-heading");
    if (heading && heading.getBoundingClientRect().bottom > window.innerHeight) heading.scrollIntoView({ block: "start" });
  }, [reveal]);
  const [arrival, setArrival] = useState(0);
  const firstRoute = useRef(route);
  useEffect(() => {
    if (!route || route === firstRoute.current) return;
    if (route.host) setSelected(route.host);
    if (route.host || route.tab) {
      setArrival((n) => n + 1);
      setReveal((n) => n + 1);
    }
  }, [route]);
  const accountActions: AccountActions = {
    login: (engine, account) => setLogin({ host: id, engine, account }),
    add: (engine, name) => actions.addAccount(id, engine, name),
    remove: (account) => actions.removeAccount(id, account),
  };
  return (
    <div className="hosts servers">
      <header className="bar">
        <MenuButton />
        <h1>Hosts</h1>
        <span className="spacer" />
        {!adding && (
          <button type="button" className="btn" onClick={() => setAdding(true)}>
            <Icon d={PLUS} size={13} />
            Add host
          </button>
        )}
      </header>
      <div className="scroll">
        <div className="focused-page" ref={page}>
          <MobileSetup
            mobile={state.mobile}
            targets={phoneTargets(
              [
                { id: "local", name: hostName(state, "local"), mobile: state.mobile },
                ...state.hosts.map((h) => ({ id: h.id, name: h.name, mobile: state.hostMobile[h.id] })),
              ],
              location.origin,
            )}
          />
          {adding && (
            <AddHost actions={actions} hosts={state.hosts} errorCount={state.errorCount} connected={state.connected} onDone={() => setAdding(false)} />
          )}
          <div className="focused-hosts" aria-label="Choose a host">
            {["local", ...state.hosts.map((h) => h.id)].map((h) => (
              <HostSummary
                key={h}
                state={state}
                id={h}
                selected={h === id}
                onSelect={() => {
                  setSelected(h);
                  setReveal((n) => n + 1);
                }}
              />
            ))}
          </div>
          <HostInspector
            key={`${id}:${arrival}`}
            initialTab={route?.host === undefined || route.host === id ? route?.tab : undefined}
            state={state}
            actions={actions}
            id={id}
            onLogin={(engine) => setLogin({ host: id, engine })}
            accountActions={accountActions}
          />
          {state.hosts.length === 0 && !adding && (
            <button type="button" className="btn-quiet host-empty" onClick={() => setAdding(true)}>
              <Icon d={CLOUD} />
              <span>
                <strong>Run sessions on another machine</strong>
                <span className="muted small">Add a server or desktop you reach over SSH.</span>
              </span>
            </button>
          )}
        </div>
      </div>
      {login && <LoginDialog state={state} actions={actions} host={login.host} engine={login.engine} account={login.account} onClose={() => setLogin(null)} />}
    </div>
  );
}

function SubscriptionsPage({ state, actions }: { state: State; actions: Actions }) {
  return (
    <div className="hosts">
      <header className="bar">
        <MenuButton />
        <h1>Subscriptions</h1>
      </header>
      <div className="scroll">
        <div className="focused-page">
          <p className="muted">Your accounts and usage, across all hosts</p>
          <Subscriptions
            sources={["local", ...state.hosts.map((h) => h.id)].map((host) => ({
              host,
              name: hostName(state, host),
              usage: usageOn(state, host),
              accounts: accountsOn(state, host),
              engines: state.engines[host],
            }))}
            onManage={(host) => actions.go({ page: "hosts", ...(host ? { host } : {}), tab: "engines" })}
          />
        </div>
      </div>
    </div>
  );
}

function SessionRows({
  state,
  actions,
  sessions,
  empty = "No sessions to show",
  showHost = false,
  search,
}: {
  state: State;
  actions: Actions;
  sessions: SessionMeta[];
  empty?: string;
  showHost?: boolean;
  search?: { query: string; clear: () => void };
}) {
  if (!sessions.length && search?.query.trim())
    return (
      <div className="focused-empty" role="status">
        <strong>No sessions match your search.</strong>
        <button type="button" className="btn" onClick={search.clear}>
          Clear search
        </button>
      </div>
    );
  if (!sessions.length)
    return (
      <div className="focused-empty">
        <strong>{empty}</strong>
        <p className="muted">Start a session whenever you're ready.</p>
        <button type="button" className="btn" onClick={() => actions.go({ page: "new" })}>
          New session
        </button>
      </div>
    );
  return (
    <div className="focused-session-list">
      {sessions.map((s) => {
        const host = hostOf(s);
        const usage = state.host[host]?.sessions?.find((u) => u.id === s.id);
        const wait = queueWait(s);
        const queued = state.host[host]?.pressure || state.host[host]?.queued?.find((q) => q.id === s.id)?.reason;
        return (
          <button type="button" key={s.id} className="btn-quiet focused-session-row" onClick={() => actions.go({ page: "session", id: s.id })}>
            <span className="focused-session-identity">
              <strong>{s.title}</strong>
              <span className="muted small">
                {ENGINE_NAME[s.engine]} · {accountName(accountsOn(state, host), s.engine, accountOf(s))}
                {showHost ? ` · ${hostName(state, host)}` : ""}
              </span>
              {wait && (
                <span className={wait.stuck ? "warn small" : "muted small"}>{[wait.stuck && "Stuck", wait.text, queued].filter(Boolean).join(" · ")}</span>
              )}
            </span>
            <span className={`focused-session-state ${s.status === "needs_approval" ? "warn" : "muted"}`}>
              <span className={`dot dot-${s.status}`} />
              {!hostOnline(state, host)
                ? "Offline"
                : !s.archived
                  ? STATUS_LABEL[s.status]
                  : s.status === "idle"
                    ? "Archived"
                    : `Archived · ${STATUS_LABEL[s.status]}`}
            </span>
            <span className="focused-session-resources muted small">
              {usage ? (
                <>
                  {size(usage.memBytes)}
                  <br />
                  {usage.cpuCores.toFixed(1)} cores
                </>
              ) : (
                "—"
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function ArchivedSessionsPage({
  state,
  actions,
  seen,
  sessions,
}: {
  state: State;
  actions: Actions;
  seen: ReturnType<typeof useSeen>;
  sessions: SessionMeta[];
}) {
  const { roots, tree } = sessionTrees(sessions, (session) => (
    <SessionRow
      key={session.id}
      state={state}
      actions={actions}
      session={session}
      groups={[]}
      active={false}
      seenAt={seen.seenAt(session.id)}
      unread={seen.isUnread(session.id)}
      onUnread={() => seen.markUnread(session.id)}
      onRead={() => seen.markRead(session.id)}
    />
  ));
  return (
    <div className="hosts">
      <header className="bar">
        <MenuButton />
        <h1>Archived sessions</h1>
      </header>
      <div className="scroll">
        <main className="focused-page">
          {sessions.length ? (
            <div className="archived-session-list">{roots(sessions).map(tree)}</div>
          ) : (
            <div className="focused-empty" role="status">
              No archived sessions.
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

function SessionsPage({ state, actions }: { state: State; actions: Actions }) {
  const [filter, setFilter] = useState<"active" | "all" | "archived">("active");
  const [query, setQuery] = useState("");
  const sessions = Object.values(state.sessions)
    .filter((s) => !hiddenFromSidebar(s))
    .filter((s) => (filter === "archived" ? s.archived : filter === "all" || !s.archived))
    .filter((s) =>
      `${s.title} ${s.cwd} ${ENGINE_NAME[s.engine]} ${accountName(accountsOn(state, hostOf(s)), s.engine, accountOf(s))} ${hostName(state, hostOf(s))}`
        .toLowerCase()
        .includes(query.toLowerCase()),
    )
    .sort((a, b) => b.updatedAt - a.updatedAt);
  return (
    <div className="hosts">
      <header className="bar">
        <MenuButton />
        <h1>Sessions</h1>
        <span className="spacer" />
        <button type="button" className="btn" onClick={() => actions.go({ page: "new" })}>
          <Icon d={PLUS} />
          New session
        </button>
      </header>
      <div className="scroll">
        <div className="focused-page">
          <div className="sessions-toolbar">
            <div className="focused-tabs" role="group" aria-label="Session visibility">
              {(
                [
                  ["active", "Active"],
                  ["all", "All sessions"],
                  ["archived", "Archived"],
                ] as const
              ).map(([key, label]) => (
                <button
                  type="button"
                  className={`tab ${filter === key ? "active" : ""}`}
                  key={key}
                  aria-pressed={filter === key}
                  onClick={() => setFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <input className="field" aria-label="Search sessions" placeholder="Search sessions" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <SessionRows state={state} actions={actions} sessions={sessions} showHost search={{ query, clear: () => setQuery("") }} />
        </div>
      </div>
    </div>
  );
}
