import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { isAgentConversation } from "@/entities/agent";
import { hiddenFromSidebar } from "@/entities/automation";
import { accountOf } from "@/entities/engine";
import { shownHosts, useHiddenHosts } from "@/entities/host";
import { PeekScope } from "@/entities/pull-request";
import { rowState, sidebarLayout, useSeen } from "@/entities/session";
import { mateOfDm, slackChannelMuted, slackInboxWithMutes, useMutedSlackChannels } from "@/entities/slack";
import { type Actions, accountsOn, hostName, hostOnline, usageOn } from "@/entities/yard";
import { HostStatusChip } from "@/features/host-status";
import { MobileSetupButton } from "@/features/mobile-setup";
import { SlackIcons } from "@/features/slack-icons";
import { type UsageAccount, UsageBar } from "@/features/usage-meters";
import { AgentView } from "@/pages/agent";
import { AgentForm } from "@/pages/agent-form";
import { AgentSessionsPage, AgentsPage, NewAgentRedirect } from "@/pages/agents";
import { ApprovalsPage } from "@/pages/approvals";
import { ArchivedSessionsPage } from "@/pages/archived-sessions";
import { AutomationForm, AutomationsPage } from "@/pages/automations";
import { ConnectorsPage } from "@/pages/connectors";
import { Hosts } from "@/pages/hosts";
import { NewSession } from "@/pages/new-session";
import { ReviewPage } from "@/pages/review";
import { SessionsPage } from "@/pages/sessions";
import { SettingsPage } from "@/pages/settings";
import { SlackConversationPage } from "@/pages/slack";
import { SubscriptionsPage } from "@/pages/subscriptions";
import { hostOf, type SessionMeta } from "@/shared/api";
import { NARROW, type Route, routeHash } from "@/shared/config";
import { dragHasFiles, useEscape, useMedia, usePanelCollapsed, useWidth } from "@/shared/lib";
import { CLOSE, DrawerContext, HistoryContext, Icon, LEFT_PANEL, MenuButton, PLUG, Resizer } from "@/shared/ui";
import { ImportDialog } from "@/widgets/import-dialog";
import { type Attention, historyShortcut, type NavigationEntry, NavigationPalette, navigationShortcut } from "@/widgets/navigation-palette";
import { SessionView } from "@/widgets/session-view";
import { Sidebar, SidebarRail } from "@/widgets/sidebar";
import { sendUpdateAction, useAppUpdate } from "../model/appUpdate";
import { useYard } from "../model/useYard";

const SIDEBAR_W = 248;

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
            {route.page === "agent" &&
              (state.agents.some((a) => a.id === route.id) ? (
                <AgentView state={state} actions={actions} id={route.id} />
              ) : (
                <AgentsPage state={state} actions={actions} />
              ))}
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
