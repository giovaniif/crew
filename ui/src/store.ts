import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { returnToComposer } from "./compose";
import type { Artifact, ArtifactPatch, ArtifactRef, VoiceStatus } from "./protocol";
import {
  type AccountEntry,
  type Agent,
  type AgentEvent,
  type AgentRequest,
  type Attachment,
  type Automation,
  applyEvent,
  type BranchList,
  type Changes,
  type ClaudeSessionList,
  type ConnectorEngine,
  type Decision,
  type DesignAccount,
  type DesignBrief,
  type DirList,
  type Engine,
  type EngineStates,
  type Host,
  type HostEntry,
  type HostInstallMsg,
  type Item,
  type KillReply,
  type LoginState,
  type McpAuthState,
  type McpStatus,
  type Models,
  type Permission,
  type PressureEpisode,
  type ProcRow,
  type PrResult,
  type QueueReturned,
  type SessionMeta,
  type SlackAppMember,
  type SlackChannel,
  type SlackConversation,
  type SlackMessage,
  type SlackPage,
  type SlackPerson,
  type SlackSearchHit,
  type SlackSync,
  type SlackView,
  type Usage,
} from "./protocol";
import { type PeekResult, peekKey, peekResult, prPeeks } from "./prPeek";
import { rememberSession } from "./sessionDefaults";
import { applyMessage, mateOfSlackRoute, mergePage, pageKey } from "./slackInbox";

export type VoiceChange = { language: string } | { model: string } | { download: string };

import { relocated } from "./agents";
import { base64ToBlob, fileToBase64, Replies, tooLarge } from "./attach";
import { fileError } from "./fileLinks";
import { inMobileApp, type MobileStatus } from "./mobile";
import { createNotifier } from "./notify";
import { mergePages } from "./pressure";
import type { WidgetRecord } from "./widget";

export interface PromptSkill {
  name: string;
  description: string;
}

export type UploadTarget = { host?: string; sessionId?: string };

const thumbs = new Map<string, Promise<string>>();
const widgets = new Map<string, Promise<{ widget?: WidgetRecord; error?: string }>>();

export type Route =
  | { page: "new"; parent?: string }
  | { page: "hosts"; host?: string; tab?: "sessions" | "engines" | "system" }
  | { page: "subscriptions" }
  | { page: "sessions" }
  | { page: "archivedSessions" }
  | { page: "agents" }
  | { page: "agent"; id: string }
  | { page: "agentSessions"; id: string }
  | { page: "agentEdit"; id: string }
  | { page: "settings" }
  | { page: "session"; id: string }
  | { page: "review"; id: string }
  | { page: "automations" }
  | { page: "connectors" }
  | { page: "slack"; team: string; channel: string; thread?: string; focus?: string; work?: string }
  | { page: "approvals" }
  | { page: "automation"; host: string; id: string };

export function routeHash(route: Route): string {
  switch (route.page) {
    case "new":
      return route.parent ? `#/new/${encodeURIComponent(route.parent)}` : "#/";
    case "session":
      return `#/s/${encodeURIComponent(route.id)}`;
    case "review":
      return `#/s/${encodeURIComponent(route.id)}/review`;
    case "agents":
      return "#/agents";
    case "agent":
      return `#/agents/${encodeURIComponent(route.id)}`;
    case "agentSessions":
      return `#/agents/${encodeURIComponent(route.id)}/sessions`;
    case "agentEdit":
      return `#/agents/${encodeURIComponent(route.id)}/edit`;
    case "hosts": {
      const query = new URLSearchParams();
      if (route.host) query.set("host", route.host);
      if (route.tab) query.set("tab", route.tab);
      return `#/hosts${query.size ? `?${query}` : ""}`;
    }
    case "subscriptions":
      return "#/subscriptions";
    case "sessions":
      return "#/sessions";
    case "archivedSessions":
      return "#/sessions/archived";
    case "settings":
      return "#/settings";
    case "automations":
      return "#/automations";
    case "connectors":
      return "#/connectors";
    case "approvals":
      return "#/approvals";
    case "slack": {
      const query = new URLSearchParams();
      if (route.thread) query.set("thread", route.thread);
      if (route.focus) query.set("focus", route.focus);
      if (route.work) query.set("work", route.work);
      return `#/slack/${encodeURIComponent(route.team)}/${encodeURIComponent(route.channel)}${query.size ? `?${query}` : ""}`;
    }
    case "automation":
      return `#/automations/${encodeURIComponent(route.host)}/${encodeURIComponent(route.id)}`;
    default:
      return "#/";
  }
}

export function parseHash(hash: string): Route {
  try {
    const child = /^#\/new\/([^/]+)$/.exec(hash);
    if (child) return { page: "new", parent: decodeURIComponent(child[1]) };
    const r = /^#\/s\/([^/]+)\/review$/.exec(hash);
    if (r) return { page: "review", id: decodeURIComponent(r[1]) };
    const s = /^#\/s\/(.+)$/.exec(hash);
    if (s) return { page: "session", id: decodeURIComponent(s[1]) };
    const e = /^#\/agents\/([^/]+)\/edit$/.exec(hash);
    if (e) return { page: "agentEdit", id: decodeURIComponent(e[1]) };
    const sessions = /^#\/agents\/([^/]+)\/sessions$/.exec(hash);
    if (sessions) return { page: "agentSessions", id: decodeURIComponent(sessions[1]) };
    const g = /^#\/agents\/([^/]+)$/.exec(hash);
    if (g) return { page: "agent", id: decodeURIComponent(g[1]) };
    const k = /^#\/slack\/([^/?]+)\/([^/?]+)(?:\?(.*))?$/.exec(hash);
    if (k) {
      const query = new URLSearchParams(k[3]);
      const thread = query.get("thread");
      const focus = query.get("focus");
      const work = query.get("work");
      return {
        page: "slack",
        team: decodeURIComponent(k[1]),
        channel: decodeURIComponent(k[2]),
        ...(thread ? { thread } : {}),
        ...(focus ? { focus } : {}),
        ...(work ? { work } : {}),
      };
    }
    const a = /^#\/automations\/([^/]+)\/([^/]+)$/.exec(hash);
    if (a) return { page: "automation", host: decodeURIComponent(a[1]), id: decodeURIComponent(a[2]) };
  } catch {
    return { page: "new" };
  }
  if (hash.startsWith("#/hosts?")) {
    const query = new URLSearchParams(hash.slice("#/hosts?".length));
    const host = query.get("host");
    const tab = query.get("tab");
    return { page: "hosts", ...(host ? { host } : {}), ...(tab === "sessions" || tab === "engines" || tab === "system" ? { tab } : {}) };
  }
  if (hash === "#/approvals") return { page: "approvals" };
  if (hash === "#/subscriptions") return { page: "subscriptions" };
  if (hash === "#/sessions") return { page: "sessions" };
  if (hash === "#/sessions/archived") return { page: "archivedSessions" };
  if (hash === "#/agents" || hash === "#/assistant") return { page: "agents" };
  if (hash === "#/automations") return { page: "automations" };
  if (hash === "#/settings") return { page: "settings" };
  if (hash === "#/connectors") return { page: "connectors" };
  return hash === "#/hosts" ? { page: "hosts" } : { page: "new" };
}

interface Thread {
  next: number;
  items: Item[];
  early: { seq: number; event: AgentEvent }[];
}

export interface State {
  mobile: MobileStatus;
  hostMobile: Record<string, MobileStatus>;
  slack: SlackView | null;
  slackInbox: SlackConversation[];
  slackSync: SlackSync | null;
  slackFrom: string | null;
  slackSides: Record<string, { inbox: SlackConversation[]; sync: SlackSync | null }>;
  slackPages: Record<string, SlackPage>;
  agents: Agent[];
  connected: boolean;
  route: Route;
  restore: string | null;
  sessions: Record<string, SessionMeta>;
  threads: Record<string, Thread>;
  changes: Record<string, Changes>;
  pr: Record<string, PrResult>;
  procs: Record<string, ProcRow[]>;
  pressureOlder: Record<string, { episodes: PressureEpisode[]; more: boolean; loading: boolean }>;
  hosts: HostEntry[];
  models: Record<string, Models>;
  usage: Record<string, Usage>;
  host: Record<string, Host>;
  localName: string;
  home: Record<string, string>;
  workspace: Record<string, string>;
  engines: Record<string, EngineStates>;
  accounts: Record<string, AccountEntry[]>;
  logins: Record<string, LoginState>;
  linkDown: Record<string, boolean>;
  hostEpoch: number;
  branches: Record<string, BranchList>;
  dirs: Record<string, DirList>;
  claudeSessions: Record<string, ClaudeSessionList>;
  importError: string | null;
  automations: Record<string, Automation[]>;
  mcp: Record<string, McpStatus & { loading?: boolean }>;
  mcpAuth: Record<string, McpAuthState>;
  mcpChange: Record<string, { state: "adding" | "removing" | "done" | "failed"; error?: string }>;
  installs: Record<string, { lines: string[]; running: boolean; ok?: boolean }>;
  error: string | null;
  errorCount: number;
  notice: string | null;
}

export type SlackOp = "slack.me.retry" | "slack.allow" | "slack.disallow";
export type SlackAppOp =
  | "slack.grant"
  | "slack.me.create"
  | "slack.me.authorize"
  | "slack.me.files"
  | "slack.me.userToken"
  | "slack.me.appToken"
  | "slack.me.remove"
  | "slack.app.create"
  | "slack.app.authorize"
  | "slack.app.botToken"
  | "slack.app.appToken"
  | "slack.app.allow"
  | "slack.app.disallow"
  | "slack.app.remove"
  | "slack.app.icon"
  | "slack.publicUrl";

type Action =
  | { t: "socket"; connected: boolean }
  | { t: "route"; route: Route }
  | { t: "dismiss" }
  | { t: "deciding"; sessionId: string; requestId: string }
  | { t: "pressureLoading"; host: string }
  | { t: "server"; msg: any };

const emptyThread = (): Thread => ({ next: -1, items: [], early: [] });

export const initial: State = {
  mobile: { configured: false },
  hostMobile: {},
  slack: null,
  slackInbox: [],
  slackSync: null,
  slackFrom: null,
  slackSides: {},
  slackPages: {},
  agents: [],
  connected: false,
  route: { page: "new" },
  restore: null,
  sessions: {},
  threads: {},
  changes: {},
  pr: {},
  procs: {},
  pressureOlder: {},
  hosts: [],
  models: {},
  usage: {},
  host: {},
  localName: "",
  home: {},
  workspace: {},
  engines: {},
  accounts: {},
  logins: {},
  linkDown: {},
  hostEpoch: 0,
  branches: {},
  dirs: {},
  claudeSessions: {},
  importError: null,
  automations: {},
  mcp: {},
  mcpAuth: {},
  mcpChange: {},
  installs: {},
  error: null,
  errorCount: 0,
  notice: null,
};

export function slackSource(state: Pick<State, "slack" | "hosts">): string | null {
  if (state.slack?.me?.step === "ready") return null;
  const sides = state.slack?.hosts ?? {};
  const order = state.hosts.map((h) => h.id);
  const ready = Object.keys(sides).filter((id) => sides[id].me?.step === "ready");
  ready.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return ready[0] ?? null;
}

export function slackMe(state: Pick<State, "slack" | "slackFrom">) {
  return (state.slackFrom ? state.slack?.hosts?.[state.slackFrom]?.me : state.slack?.me) ?? null;
}

const NO_CONVERSATIONS: SlackConversation[] = [];

function settleSlack(prev: State, next: State): State {
  if (prev.slack === next.slack && prev.slackSides === next.slackSides && prev.hosts === next.hosts) return next;
  const from = slackSource(next);
  const side = next.slackSides[from ?? "local"];
  const inbox = side?.inbox ?? NO_CONVERSATIONS;
  const sync = side?.sync ?? null;
  if (from === next.slackFrom && inbox === next.slackInbox && sync === next.slackSync) return next;
  return { ...next, slackFrom: from, slackInbox: inbox, slackSync: sync, slackPages: from !== next.slackFrom || !inbox.length ? {} : next.slackPages };
}

export function reduce(state: State, action: Action): State {
  return mateDm(settleSlack(state, reduceAction(state, action)));
}

function mateDm(state: State): State {
  const mate = mateOfSlackRoute(state.route, state.slackInbox, state.agents, state.slack?.agentApps);
  return mate ? go(state, { page: "agent", id: mate }) : state;
}

function reduceAction(state: State, action: Action): State {
  switch (action.t) {
    case "socket":
      return action.connected
        ? { ...state, connected: true }
        : { ...state, connected: false, threads: {}, mcp: without(state.mcp, (key) => !!state.mcp[key].loading) };
    case "route":
      return go(state, action.route);
    case "dismiss":
      return { ...state, error: null, notice: null };
    case "pressureLoading": {
      const old = state.pressureOlder[action.host];
      return { ...state, pressureOlder: { ...state.pressureOlder, [action.host]: { episodes: old?.episodes ?? [], more: old?.more ?? true, loading: true } } };
    }
    case "deciding": {
      const thread = state.threads[action.sessionId];
      if (!thread) return state;
      const items = thread.items.map((it) => (it.kind === "approval" && it.requestId === action.requestId ? { ...it, sending: true } : it));
      return { ...state, threads: { ...state.threads, [action.sessionId]: { ...thread, items } } };
    }
    case "server":
      return restored(reduceServer(state, action.msg));
  }
}

function releaseApprovals(threads: Record<string, Thread>): Record<string, Thread> {
  const out: Record<string, Thread> = {};
  for (const [id, thread] of Object.entries(threads)) {
    const held = thread.items.some((it) => it.kind === "approval" && it.sending);
    out[id] = held ? { ...thread, items: thread.items.map((it) => (it.kind === "approval" && it.sending ? { ...it, sending: false } : it)) } : thread;
  }
  return out;
}

export function go(state: State, route: Route): State {
  if (route.page === "session" && !state.sessions[route.id]) return { ...state, route: { page: "new" }, restore: route.id };
  return { ...state, route: followAgent(state.agents, route), restore: null };
}

function followAgent(agents: Agent[], route: Route): Route {
  if (route.page !== "agent" && route.page !== "agentEdit") return route;
  const id = relocated(agents, route.id);
  return id && id !== route.id ? { ...route, id } : route;
}

function restored(state: State): State {
  return state.restore && state.sessions[state.restore] ? { ...state, route: { page: "session", id: state.restore }, restore: null } : state;
}

const EMPTY_MODELS: Models = { claude: [], codex: [] };
const NO_USAGE: Usage = {};
const NO_ACCOUNTS: AccountEntry[] = [];

export const branchKey = (host: string, cwd: string) => `${host}\n${cwd}`;
export const mcpKey = (host: string, engine: ConnectorEngine, account = "default") => `${host}\n${engine}\n${account}`;
export const mcpAuthKey = (host: string, engine: ConnectorEngine, account: string, server: string) => `${mcpKey(host, engine, account)}\n${server}`;
export const loginKey = (host: string, engine: Engine, account = "default") =>
  account === "default" ? `${host}\n${engine}` : `${host}\n${engine}\n${account}`;
export const accountsOn = (state: State, host: string): AccountEntry[] => state.accounts[host] ?? NO_ACCOUNTS;

export const GROUP_NAME_MAX = 60;
export const cleanGroupName = (name: string) => name.trim().slice(0, GROUP_NAME_MAX);

export interface SidebarLayout {
  pinned: SessionMeta[];
  ungrouped: SessionMeta[];
  groups: { name: string; sessions: SessionMeta[] }[];
  archived: SessionMeta[];
}

export function sidebarLayout(sessions: SessionMeta[]): SidebarLayout {
  const byCreated = [...sessions].sort((a, b) => b.createdAt - a.createdAt);
  const live = byCreated.filter((s) => !s.archived);
  const named = new Map<string, SessionMeta[]>();
  for (const s of live) {
    if (s.pinned || !s.group) continue;
    named.set(s.group, [...(named.get(s.group) ?? []), s]);
  }
  const groups = [...named.entries()]
    .map(([name, list]) => ({ name, sessions: list.sort((a, b) => b.updatedAt - a.updatedAt) }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || (a.name < b.name ? -1 : 1));
  return {
    pinned: live.filter((s) => s.pinned),
    ungrouped: live.filter((s) => !s.pinned && !s.group),
    groups,
    archived: byCreated.filter((s) => s.archived),
  };
}

export const hostOf = (s: SessionMeta | undefined) => s?.host || "local";
export const historyLoaded = (state: State, id: string): boolean => (state.threads[id]?.next ?? -1) >= 0;
export const modelsOn = (state: State, host: string): Models => state.models[host] ?? EMPTY_MODELS;
export const usageOn = (state: State, host: string): Usage => state.usage[host] ?? NO_USAGE;
export const homeOn = (state: State, host: string): string => state.home[host] ?? "";
export const hostName = (state: State, host: string): string =>
  host === "local" ? state.host.local?.name || state.localName || "This Mac" : (state.hosts.find((h) => h.id === host)?.name ?? host);
export const hostErrorText = (state: State, host: string | undefined, message: string): string =>
  host && host !== "local" && message.startsWith("unknown op")
    ? `${hostName(state, host)} runs an older Crew. Use Update Crew on its card in Hosts, then try again.`
    : message;
export const hostOnline = (state: State, host: string): boolean =>
  host === "local" ? state.connected : state.connected && !state.linkDown[host] && state.hosts.some((h) => h.id === host && h.status === "connected");

export function voiceHostOrder(state: State, own: string): string[] {
  return [...new Set([own, "local", ...state.hosts.map((h) => h.id)])].filter((id) => hostOnline(state, id));
}

function without<T>(rec: Record<string, T>, drop: (key: string) => boolean): Record<string, T> {
  return Object.fromEntries(Object.entries(rec).filter(([k]) => !drop(k)));
}

function replaceHostSessions(state: State, host: string, list: SessionMeta[]): State {
  const gone = (id: string) => hostOf(state.sessions[id]) === host;
  const sessions = without(state.sessions, gone);
  for (const s of list) sessions[s.id] = s;
  const threads = without(state.threads, gone);
  const route = state.route.page === "session" && !sessions[state.route.id] ? ({ page: "new" } as Route) : state.route;
  return { ...state, sessions, threads, route, hostEpoch: state.hostEpoch + 1 };
}

function reduceServer(state: State, msg: any): State {
  switch (msg.op) {
    case "mobile.status":
      return msg.hostId ? { ...state, hostMobile: { ...state.hostMobile, [msg.hostId]: msg.mobile } } : { ...state, mobile: msg.mobile };
    case "agents": {
      if (msg.hostId) return state;
      const agents = (msg.agents as Agent[] | undefined) ?? [];
      return { ...state, agents, route: followAgent(agents, state.route) };
    }
    case "slack":
      return msg.hostId ? state : { ...state, slack: msg.slack as SlackView };
    case "slack.inbox": {
      const side = (msg.hostId as string | undefined) ?? "local";
      const list = (msg.conversations as SlackConversation[] | undefined) ?? [];
      return { ...state, slackSides: { ...state.slackSides, [side]: { inbox: list, sync: state.slackSides[side]?.sync ?? null } } };
    }
    case "slack.inbox.sync": {
      const side = (msg.hostId as string | undefined) ?? "local";
      return {
        ...state,
        slackSides: {
          ...state.slackSides,
          [side]: { inbox: state.slackSides[side]?.inbox ?? NO_CONVERSATIONS, sync: (msg.sync as SlackSync | undefined) ?? null },
        },
      };
    }
    case "slack.inbox.loading": {
      const key = pageKey(msg.team, msg.channel, msg.thread);
      const old = state.slackPages[key];
      return {
        ...state,
        slackPages: {
          ...state.slackPages,
          [key]: { messages: old?.messages ?? [], users: old?.users ?? {}, faces: old?.faces ?? {}, more: old?.more ?? false, loading: true },
        },
      };
    }
    case "slack.inbox.messages": {
      if (((msg.hostId as string | undefined) ?? null) !== state.slackFrom) return state;
      const key = pageKey(msg.team, msg.channel, msg.thread);
      const page = mergePage(state.slackPages[key], (msg.messages as SlackMessage[]) ?? [], msg.users ?? {}, !!msg.more, !!msg.before, msg.faces ?? {});
      return { ...state, slackPages: { ...state.slackPages, [key]: page } };
    }
    case "slack.inbox.message":
      if (((msg.hostId as string | undefined) ?? null) !== state.slackFrom) return state;
      return { ...state, slackPages: applyMessage(state.slackPages, msg.team, msg.channel, msg.message as SlackMessage, msg.users ?? {}, msg.faces ?? {}) };
    case "snapshot": {
      const hosts = (msg.hosts ?? []) as HostEntry[];
      const known = new Set(hosts.map((h) => h.id));
      const next = replaceHostSessions({ ...state, hosts }, "local", msg.sessions as SessionMeta[]);
      const sessions = without(next.sessions, (id) => {
        const h = hostOf(next.sessions[id]);
        return h !== "local" && !known.has(h);
      });
      const route = next.route.page === "session" && !sessions[next.route.id] ? ({ page: "new" } as Route) : next.route;
      return {
        ...next,
        mobile: msg.mobile ?? { configured: false },
        slack: (msg.slack as SlackView | undefined) ?? null,
        slackSides: {
          ...next.slackSides,
          local: { inbox: (msg.slackInbox as SlackConversation[] | undefined) ?? [], sync: (msg.slackSync as SlackSync | undefined) ?? null },
        },
        agents: (msg.agents as Agent[] | undefined) ?? [],
        sessions,
        route,
        linkDown: {},
        models: { ...state.models, local: msg.models ?? EMPTY_MODELS },
        usage: { ...state.usage, local: msg.usage ?? {} },
        accounts: { ...state.accounts, local: msg.accounts ?? [] },
        host: msg.host ? { ...state.host, local: msg.host } : state.host,
        localName: msg.hostName ?? "",
        home: { ...state.home, local: msg.home ?? "" },
        workspace: { ...state.workspace, local: msg.workspace || msg.home || "" },
        engines: without(state.engines, (h) => h === "local"),
        automations: { ...state.automations, local: (msg.automations as Automation[] | undefined) ?? [] },
      };
    }
    case "host.snapshot": {
      const id = msg.hostId as string;
      const next = replaceHostSessions(state, id, msg.sessions as SessionMeta[]);
      return {
        ...next,
        linkDown: { ...state.linkDown, [id]: false },
        hostMobile: msg.mobile ? { ...next.hostMobile, [id]: msg.mobile } : next.hostMobile,
        models: { ...state.models, [id]: msg.models ?? EMPTY_MODELS },
        usage: { ...state.usage, [id]: msg.usage ?? {} },
        accounts: { ...state.accounts, [id]: msg.accounts ?? [] },
        host: msg.host ? { ...state.host, [id]: msg.host } : state.host,
        home: { ...state.home, [id]: msg.home ?? "" },
        workspace: { ...state.workspace, [id]: msg.workspace || msg.home || "" },
        engines: without(state.engines, (h) => h === id),
        automations: { ...state.automations, [id]: (msg.automations as Automation[] | undefined) ?? [] },
        slackSides: {
          ...state.slackSides,
          [id]: { inbox: (msg.slackInbox as SlackConversation[] | undefined) ?? [], sync: (msg.slackSync as SlackSync | undefined) ?? null },
        },
      };
    }
    case "accounts":
      return { ...state, accounts: { ...state.accounts, [msg.hostId ?? "local"]: msg.accounts ?? [] } };
    case "host.down":
      return {
        ...state,
        linkDown: { ...state.linkDown, [msg.hostId]: true },
        mcp: without(state.mcp, (key) => key.startsWith(`${msg.hostId}\n`) && !!state.mcp[key].loading),
      };
    case "hosts": {
      const hosts = msg.hosts as HostEntry[];
      const known = new Set(["local", ...hosts.map((h) => h.id)]);
      const gone = (id: string) => !known.has(hostOf(state.sessions[id]));
      const sessions = without(state.sessions, gone);
      const route = state.route.page === "session" && !sessions[state.route.id] ? ({ page: "new" } as Route) : state.route;
      return {
        ...state,
        hosts,
        sessions,
        route,
        threads: without(state.threads, gone),
        host: without(state.host, (h) => !known.has(h)),
        models: without(state.models, (h) => !known.has(h)),
        accounts: without(state.accounts, (h) => !known.has(h)),
        automations: without(state.automations, (h) => !known.has(h)),
        hostMobile: without(state.hostMobile, (h) => !known.has(h)),
      };
    }
    case "session":
      return { ...state, sessions: { ...state.sessions, [msg.session.id]: msg.session } };
    case "session.deleted": {
      const id = msg.sessionId as string;
      const { [id]: _s, ...sessions } = state.sessions;
      const { [id]: _t, ...threads } = state.threads;
      const { [id]: _c, ...changes } = state.changes;
      const { [id]: _p, ...procs } = state.procs;
      const route = state.route.page === "session" && state.route.id === id ? ({ page: "new" } as Route) : state.route;
      return { ...state, sessions, threads, changes, procs, route };
    }
    case "created":
      return { ...state, route: { page: "session", id: msg.sessionId }, restore: null };
    case "models":
      return { ...state, models: { ...state.models, [msg.hostId ?? "local"]: msg.models } };
    case "usage":
      return { ...state, usage: { ...state.usage, [msg.hostId ?? "local"]: msg.usage } };
    case "host":
      return { ...state, host: { ...state.host, [msg.hostId ?? "local"]: msg.host } };
    case "changes":
      return { ...state, changes: { ...state.changes, [msg.sessionId]: msg.changes } };
    case "pr":
      return { ...state, pr: { ...state.pr, [msg.sessionId]: msg.pr } };
    case "session.procs":
      return { ...state, procs: { ...state.procs, [msg.sessionId]: msg.procs } };
    case "host.pressure": {
      const id = msg.hostId ?? "local";
      const old = state.pressureOlder[id]?.episodes ?? [];
      return {
        ...state,
        pressureOlder: {
          ...state.pressureOlder,
          [id]: { episodes: mergePages(old, (msg.episodes as PressureEpisode[]) ?? []), more: !!msg.more, loading: false },
        },
      };
    }
    case "error": {
      if (msg.for === "engines.status" || msg.for === "session.procs") return state;
      if (msg.for === "host.pressure") {
        const id = msg.hostId ?? "local";
        return {
          ...state,
          pressureOlder: { ...state.pressureOlder, [id]: { episodes: state.pressureOlder[id]?.episodes ?? [], more: false, loading: false } },
        };
      }
      if (msg.for === "session.import") return { ...state, importError: msg.message };
      if (msg.for === "mcp.add" || msg.for === "mcp.remove") {
        const host = msg.hostId ?? "local";
        const hidden = host !== "local" && !hostOnline(state, host);
        const mcpChange = { ...state.mcpChange };
        for (const [key, ch] of Object.entries(mcpChange)) {
          if (!key.startsWith(`${host}\n`) || (ch.state !== "adding" && ch.state !== "removing")) continue;
          if (hidden && ch.state === "adding") delete mcpChange[key];
          else mcpChange[key] = { state: "failed", error: msg.message };
        }
        return hidden ? { ...state, mcpChange, error: msg.message, errorCount: state.errorCount + 1 } : { ...state, mcpChange };
      }
      if (typeof msg.for === "string" && msg.for.startsWith("mcp.")) {
        const host = msg.hostId ?? "local";
        const error = /unknown op/.test(msg.message ?? "")
          ? "This host's Crew is older and cannot list connectors. Update it from the Hosts page."
          : msg.message;
        const mcp = { ...state.mcp };
        const target = typeof msg.engine === "string" ? mcpKey(host, msg.engine, msg.account ?? "default") : null;
        for (const [key, st] of Object.entries(mcp)) {
          if (st.loading && (target ? key === target : key.startsWith(`${host}\n`))) mcp[key] = { ...st, loading: false, error };
        }
        return { ...state, mcp };
      }
      const threads = msg.for === "session.approve" ? releaseApprovals(state.threads) : state.threads;
      const error = hostErrorText(state, msg.hostId, msg.message);
      return { ...state, threads, error, errorCount: state.errorCount + 1 };
    }
    case "git.branches": {
      const reply = msg as BranchList;
      return { ...state, branches: { ...state.branches, [branchKey(reply.hostId ?? "local", reply.cwd)]: reply } };
    }
    case "host.install": {
      const m = msg as HostInstallMsg;
      const prev = state.installs[m.hostId];
      const base = prev?.running ? prev : { lines: [], running: true };
      const next = m.done
        ? { ...(prev ?? base), running: false, ok: !!m.ok }
        : { ...base, running: true, ok: undefined, lines: [...base.lines, m.line ?? ""].slice(-200) };
      return { ...state, installs: { ...state.installs, [m.hostId]: next } };
    }
    case "automations":
      return { ...state, automations: { ...state.automations, [msg.hostId ?? "local"]: msg.automations as Automation[] } };
    case "engines":
      return {
        ...state,
        engines: { ...state.engines, [msg.hostId ?? "local"]: { ...msg.engines, accounts: msg.accounts ?? {} } as EngineStates },
      };
    case "login": {
      const key = loginKey(msg.hostId ?? "local", msg.engine, msg.account);
      const { op: _op, hostId: _h, engine: _e, account: _a, ...login } = msg;
      return { ...state, logins: { ...state.logins, [key]: login as LoginState } };
    }
    case "mcp": {
      const key = mcpKey(msg.hostId ?? "local", msg.engine, msg.account);
      const { op: _op, hostId: _h, ...status } = msg;
      return { ...state, mcp: { ...state.mcp, [key]: status as McpStatus } };
    }
    case "mcp.loading": {
      const key = mcpKey(msg.host, msg.engine, msg.account);
      const cur = state.mcp[key] ?? { engine: msg.engine, account: msg.account ?? "default" };
      return { ...state, mcp: { ...state.mcp, [key]: { ...cur, loading: true } } };
    }
    case "mcp.auth": {
      const key = mcpAuthKey(msg.hostId ?? msg.host ?? "local", msg.engine, msg.account ?? "default", msg.server);
      if (msg.state === null) {
        const { [key]: _gone, ...rest } = state.mcpAuth;
        return { ...state, mcpAuth: rest };
      }
      const { op: _op, hostId: _h, host: _ho, engine: _e, account: _a, server: _s, ...auth } = msg;
      return { ...state, mcpAuth: { ...state.mcpAuth, [key]: auth as McpAuthState } };
    }
    case "mcp.change": {
      const key = mcpAuthKey(msg.hostId ?? msg.host ?? "local", msg.engine, msg.account ?? "default", msg.name);
      if (msg.state === null) {
        const { [key]: _gone, ...rest } = state.mcpChange;
        return { ...state, mcpChange: rest };
      }
      return { ...state, mcpChange: { ...state.mcpChange, [key]: { state: msg.state, ...(msg.error ? { error: msg.error } : {}) } } };
    }
    case "import.started":
      return { ...state, importError: null };
    case "claude.sessions": {
      const reply = msg as ClaudeSessionList;
      return { ...state, claudeSessions: { ...state.claudeSessions, [reply.hostId ?? "local"]: reply } };
    }
    case "fs.dirs": {
      const reply = msg as DirList;
      return { ...state, dirs: { ...state.dirs, [branchKey(reply.hostId ?? "local", reply.path)]: reply } };
    }
    case "worktree.removed":
      return { ...state, notice: msg.message };
    case "history": {
      const prev = state.threads[msg.sessionId] ?? emptyThread();
      const events = msg.events as AgentEvent[];
      let items: Item[] = [];
      events.forEach((ev, seq) => (items = applyEvent(items, ev, seq)));
      let next = events.length;
      for (const e of prev.early.sort((a, b) => a.seq - b.seq)) {
        if (e.seq !== next) continue;
        items = applyEvent(items, e.event, e.seq);
        next++;
      }
      return { ...state, threads: { ...state.threads, [msg.sessionId]: { next, items, early: [] } } };
    }
    case "event": {
      const thread = state.threads[msg.sessionId] ?? emptyThread();
      const seq = msg.seq as number;
      let updated: Thread;
      if (thread.next < 0) {
        updated = { ...thread, early: [...thread.early, { seq, event: msg.event }] };
      } else if (seq === thread.next) {
        updated = { ...thread, next: seq + 1, items: applyEvent(thread.items, msg.event, seq) };
      } else {
        return state;
      }
      return { ...state, threads: { ...state.threads, [msg.sessionId]: updated } };
    }
    default:
      return state;
  }
}

export type FileRead = { name: string; path: string; data: Uint8Array } | { error: string };

export interface Actions {
  askAgent(agentId: string, text: string, attachments?: string[]): Promise<{ sessionId?: string; error?: string }>;
  saveAgent(agent: Partial<Agent>): Promise<{ agent?: Agent; error?: string }>;
  deleteAgent(id: string): Promise<{ error?: string }>;
  agentSeen(id: string): void;
  newAgent(choice: { engine: string; model: string; effort: string }): Promise<{ agent?: Agent; error?: string }>;
  answerRequest(id: string, part: keyof AgentRequest, allow: boolean): void;
  slackAppPeople(agentId: string, cursor: string): Promise<{ people: SlackAppMember[]; nextCursor: string; error?: string }>;
  slackApp(op: SlackAppOp, fields: Record<string, unknown>): Promise<{ slack?: SlackView; error?: string }>;

  go(route: Route): void;
  listSkills(host: string, cwd: string): Promise<PromptSkill[]>;
  dismissError(): void;
  create(input: {
    engine: Engine;
    model: string;
    effort: string;
    serviceTier?: string;
    cwd: string;
    text: string;
    permission?: Permission;
    account?: string;
    worktree: boolean;
    branch?: string;
    base?: string;
    host?: string;
    parent?: string;
    attachments?: string[];
  }): void;
  post(msg: object): void;
  onTerm(listener: (msg: any) => void): () => void;
  send(sessionId: string, text: string, attachments?: string[]): void;
  upload(file: File, target: UploadTarget): Promise<Attachment>;
  transcribe(audio: Blob, target: UploadTarget): Promise<string>;
  voiceReady(target: UploadTarget): Promise<boolean>;
  voiceSettings(host: string, change?: VoiceChange): Promise<VoiceStatus>;
  attachmentUrl(sessionId: string, attachment: Attachment): Promise<string>;
  readFile(sessionId: string, path: string): Promise<FileRead>;
  setModel(sessionId: string, model: string, effort: string): void;
  setServiceTier(sessionId: string, serviceTier: string): void;
  setPermission(sessionId: string, permission: Permission): void;
  handoff(sessionId: string, engine: Engine, model: string, effort: string, account?: string): void;
  handoffToHost(input: {
    sessionId: string;
    host: string;
    cwd: string;
    engine: Engine;
    model: string;
    effort: string;
    account: string;
    base?: string;
  }): Promise<{ error?: string }>;
  linkSession(sessionId: string, parent: string | null): void;
  unlinkHandover(sessionId: string): void;
  interrupt(sessionId: string): void;
  loadPressure(host: string, before: number): void;
  approve(sessionId: string, requestId: string, decision: Decision, answers?: Record<string, string>): void;
  connectorResolve(sessionId: string, requestId: string, service: string, outcome: "connected" | "skipped"): void;
  designAccounts(sessionId: string): Promise<{ accounts: DesignAccount[]; suggested: string | null; last: string | null } | { error: string }>;
  startDesign(
    sessionId: string,
    brief: DesignBrief,
    account: string,
    requestId?: string,
    remember?: boolean,
  ): Promise<{ sessionId: string } | { error: string }>;
  declineDesign(sessionId: string, requestId: string): void;
  continueDesign(sessionId: string, account: string): Promise<{ sessionId: string } | { error: string }>;
  pickDesign(sessionId: string, direction: string, round: number): Promise<{ error?: string }>;
  designFrame(sessionId: string, round: number, name: string): Promise<{ html: string } | { error: string }>;
  loadChanges(sessionId: string): void;
  startNow(sessionId: string): void;
  remove(sessionId: string, removeWorktree?: boolean): void;
  loadBranches(cwd: string, host: string): void;
  listDirs(path: string, host: string): void;
  rename(sessionId: string, title: string): Promise<{ error?: string }>;
  setPinned(sessionId: string, pinned: boolean): void;
  unqueue(sessionId: string, id: string, drop?: boolean): void;
  steerQueued(sessionId: string, id: string): void;
  setArchived(sessionId: string, archived: boolean): void;
  setGroup(sessionId: string, group: string | null): void;
  place(sessionId: string, update: { pinned?: boolean; group?: string | null }): void;
  login(host: string, engine: Engine, account?: string): void;
  loginCode(host: string, engine: Engine, code: string, account?: string): void;
  loginChoose(host: string, provider: string, method: number, account?: string): void;
  listClaudeSessions(host: string): void;
  importClaudeSession(host: string, claudeSessionId: string): void;
  clearImportError(): void;
  loginCancel(host: string, engine: Engine, account?: string): void;
  addAccount(host: string, engine: Engine, name: string): void;
  removeAccount(host: string, id: string): void;
  refreshUsage(host: string, engine: Engine, account: string): Promise<{ error?: string }>;
  resetUsage(host: string, engine: Engine, account: string, id: string | null): Promise<{ outcome?: string; error?: string }>;
  loadPr(sessionId: string): void;
  loadReview(sessionId: string): Promise<{ review?: import("./protocol").ReviewData; error?: string }>;
  writeStory(sessionId: string): Promise<{ story?: import("./protocol").ReviewStory; error?: string }>;
  mergePr(sessionId: string, number: number, method: "squash" | "merge" | "rebase"): Promise<{ ok?: boolean; error?: string }>;
  approvePr(sessionId: string, number: number): Promise<{ ok?: boolean; error?: string }>;
  createdPrs(sessionId: string): Promise<string[] | { error: string }>;
  loadProcs(sessionId: string): void;
  killProc(
    sessionId: string,
    pid: number,
    start: number | undefined,
    signal: "term" | "kill",
    tree: boolean,
  ): Promise<KillReply | { error: string; hostId?: string }>;
  peekPr(sessionId: string, url: string): Promise<PeekResult>;
  addHost(input: { name: string; kind: "ssh" | "direct"; destination?: string; remotePort?: number; url?: string }): void;
  removeHost(hostId: string): void;
  installHost(hostId: string): void;
  saveAutomation(host: string, automation: Partial<Automation>): Promise<{ automation?: Automation; error?: string }>;
  deleteAutomation(host: string, id: string): void;
  runAutomation(host: string, id: string): Promise<{ outcome?: string; sessionId?: string; reason?: string; error?: string }>;
  mcpStatus(host: string, engine: ConnectorEngine, account?: string): void;
  mcpAuth(host: string, engine: ConnectorEngine, account: string, server: string): void;
  mcpCallback(host: string, engine: ConnectorEngine, account: string, server: string, url: string): void;
  mcpReconnect(host: string, engine: ConnectorEngine, account: string, server: string): void;
  mcpAdd(host: string, engine: ConnectorEngine, account: string, name: string, url: string): void;
  mcpRemove(host: string, engine: ConnectorEngine, account: string, server: string): void;
  mcpChangeClear(host: string, engine: ConnectorEngine, account: string, name: string): void;
  mcpAuthClear(host: string, engine: ConnectorEngine, account: string, server: string): void;
  slack(op: SlackOp, fields?: Record<string, unknown>): void;
  slackLoad(team: string, channel: string, opts?: { before?: string; thread?: string }): void;
  slackRead(team: string, channel: string, ts: string): void;
  slackSend(team: string, channel: string, text: string, thread?: string, mentions?: string[], people?: string[]): Promise<{ error?: string }>;
  slackFile(team: string, channel: string, ts: string, id: string, thumb: boolean): Promise<{ url?: string; mime?: string; error?: string }>;
  slackUpload(team: string, channel: string, files: File[], text: string, thread?: string, mentions?: string[], people?: string[]): Promise<{ error?: string }>;
  slackFavorite(team: string, channel: string, on: boolean): void;
  slackMute(team: string, channel: string, on: boolean, ifUnset?: boolean): void;
  slackPeople(): Promise<SlackPerson[]>;
  slackNames(ids: string[], agentId?: string): Promise<Record<string, string>>;
  slackSearch(query: string): Promise<SlackSearchHit[]>;
  slackOpenThread(team: string, channel: string): Promise<{ error?: string }>;
  slackSyncSeen(): void;
  slackSyncRetry(): void;
  slackReact(team: string, channel: string, ts: string, name: string, add: boolean): Promise<{ error?: string }>;
  slackChannels(): Promise<{ channels?: SlackChannel[]; error?: string }>;
  slackImport(channel: string, on: boolean): Promise<{ error?: string }>;
  slackAutoImport(on: boolean): Promise<{ error?: string }>;
  openMermaid(sessionId: string, path: string): Promise<{ id?: string; error?: string }>;
  openMarkdown(sessionId: string, path: string): Promise<string | undefined>;
  readMarkdown(sessionId: string, path: string): Promise<{ text: string } | { error: string }>;
  saveMarkdown(sessionId: string, path: string, base: string, text: string): Promise<{ error?: string }>;
  mermaidBoard(
    reference: ArtifactRef,
    graph: { nodes: { id: string; label: string }[]; edges: { id: string; from: string; to: string; label?: string; style?: "solid" | "dashed" }[] },
  ): Promise<{ id?: string; error?: string }>;
  loadArtifact(sessionId: string, id: string, version?: { revision?: number; turn?: number }): Promise<{ artifact?: Artifact; error?: string }>;
  editArtifact(reference: ArtifactRef, patch: ArtifactPatch, options?: { change?: string; sendNow?: boolean }): Promise<{ error?: string }>;
  widget(sessionId: string, id: string): Promise<{ widget?: WidgetRecord; error?: string }>;
  widgetCall(
    sessionId: string,
    id: string,
    tool: string,
    args: Record<string, unknown>,
    allowNotionEmbed?: boolean,
  ): Promise<{ result?: unknown; error?: string }>;
}

function socketUrl(): string {
  const override = (import.meta as any).env?.VITE_YARD_WS as string | undefined;
  if (override) return override;
  return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;
}

const onHost = (host: string, msg: object) => (host === "local" ? msg : { ...msg, host });

export function useYard(): { state: State; actions: Actions; navigation: { back: boolean; forward: boolean } } {
  const [state, dispatch] = useReducer(reduce, initial, (s) => go(s, parseHash(location.hash)));
  const socket = useRef<WebSocket | null>(null);
  const opened = useRef(new Set<string>());
  const termListeners = useRef(new Set<(msg: any) => void>());
  const replies = useRef(new Replies());
  const routeRef = useRef(state.route);
  routeRef.current = state.route;
  const sessionsRef = useRef(state.sessions);
  sessionsRef.current = state.sessions;
  const agentsRef = useRef(state.agents);
  agentsRef.current = state.agents;
  const stateRef = useRef(state);
  stateRef.current = state;
  const notifier = useRef<((msg: any) => void) | null>(null);
  notifier.current ??= createNotifier({
    openSessionId: () => {
      const route = routeRef.current;
      if (route.page === "session") return route.id;
      return route.page === "agent" ? (agentsRef.current.find((a) => a.id === route.id)?.chat ?? null) : null;
    },
    open: (id) => {
      const session = sessionsRef.current[id];
      if (!session) return;
      const agent = session.agent && (!session.host || session.host === "local") ? agentsRef.current.find((a) => a.id === session.agent) : undefined;
      dispatch({ t: "route", route: agent ? { page: "agent", id: agent.id } : { page: "session", id } });
    },
  });

  useEffect(() => {
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const connect = () => {
      const ws = new WebSocket(socketUrl());
      socket.current = ws;
      ws.onopen = () => {
        opened.current.clear();
        dispatch({ t: "socket", connected: true });
      };
      ws.onmessage = (e) => {
        let msg: any;
        try {
          msg = JSON.parse(e.data);
        } catch {
          return;
        }
        if (msg.op === "snapshot" && inMobileApp()) {
          if (msg.mobile) ws.send(JSON.stringify({ op: "mobile.connected" }));
          (window as any).CrewMobile.connected();
        }
        if (replies.current.take(msg)) return;
        notifier.current!(msg);
        if (msg.op === "error" && msg.sessionId && (msg.for === "term.open" || msg.for === "term.new")) {
          termListeners.current.forEach((listener) => listener({ ...msg, op: "term.error" }));
        } else if (typeof msg.op === "string" && msg.op.startsWith("term.")) {
          termListeners.current.forEach((listener) => listener(msg));
        } else if (msg.op === "queue.returned") {
          const back = msg as QueueReturned;
          if (back.text || back.attachments?.length) returnToComposer(back.sessionId, back.text ?? "", back.attachments);
        } else {
          dispatch({ t: "server", msg });
        }
      };
      ws.onclose = () => {
        replies.current.failAll("The connection to yardd dropped. Try again.");
        dispatch({ t: "socket", connected: false });
        if (!stopped) retry = setTimeout(connect, 1500);
      };
    };
    connect();
    const resume = () => {
      clearTimeout(retry);
      const ws = socket.current;
      if (ws) {
        ws.onclose = null;
        ws.close();
      }
      replies.current.failAll("Reconnecting to yardd.");
      dispatch({ t: "socket", connected: false });
      connect();
    };
    window.addEventListener("yard:resume", resume);
    return () => {
      stopped = true;
      window.removeEventListener("yard:resume", resume);
      clearTimeout(retry);
      socket.current?.close();
    };
  }, []);

  const post = (msg: object) => {
    const ws = socket.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  };
  const slackFrom = useRef<string | null>(null);
  slackFrom.current = state.slackFrom;
  const inboxOp = <T extends object>(msg: T) => (slackFrom.current ? { ...msg, host: slackFrom.current } : msg);
  const slackFiles = useRef(new Map<string, Promise<{ url?: string; mime?: string; error?: string }>>());

  const ask = async (msg: object, timeoutMs: number): Promise<any> => {
    const ws = socket.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return { error: "Not connected to yardd." };
    const ref = replies.current.ref();
    const reply = replies.current.wait(ref, timeoutMs);
    ws.send(JSON.stringify({ ...msg, ref }));
    return reply;
  };

  const upload = async (file: File, target: UploadTarget): Promise<Attachment> => {
    const big = tooLarge(file.size);
    if (big) throw new Error(big);
    const data = await fileToBase64(file);
    const reply = await ask({ op: "attach.put", name: file.name, mime: file.type, data, ...target }, 5 * 60_000);
    if (reply.error || !reply.attachment) throw new Error(reply.error ?? "The upload failed.");
    return reply.attachment as Attachment;
  };

  const voiceHosts = useRef(new Map<string, { at: number; ok: Promise<boolean> }>());
  const hostVoice = (host: string): Promise<boolean> => {
    const known = voiceHosts.current.get(host);
    if (known && Date.now() - known.at < 60_000) return known.ok;
    const where = host === "local" ? {} : { host };
    const ok = ask({ op: "voice.status", ...where }, 15_000).then(
      (reply) => !!reply?.voice?.available,
      () => false,
    );
    const entry = { at: Date.now(), ok };
    voiceHosts.current.set(host, entry);
    void ok.then((yes) => {
      if (!yes) entry.at = Date.now() - 59_500;
    });
    return ok;
  };
  const voiceReady = async (target: UploadTarget): Promise<boolean> => {
    const now = stateRef.current;
    const own = target.sessionId ? hostOf(sessionsRef.current[target.sessionId]) : (target.host ?? "local");
    for (const host of voiceHostOrder(now, own)) {
      if (await hostVoice(host)) return true;
    }
    return false;
  };

  const voiceSettings = async (host: string, change?: VoiceChange): Promise<VoiceStatus> => {
    const where = host === "local" ? {} : { host };
    const op = !change
      ? { op: "voice.status" }
      : "download" in change
        ? { op: "voice.model.get", model: change.download }
        : { op: "voice.configure", ...change };
    const reply = await ask({ ...op, ...where }, 15_000);
    if (!reply?.voice) throw new Error(reply?.error ?? "The host did not answer.");
    if (change) voiceHosts.current.delete(host);
    return reply as VoiceStatus;
  };

  const transcribe = async (audio: Blob, target: UploadTarget): Promise<string> => {
    const data = await fileToBase64(audio);
    const now = stateRef.current;
    const own = target.sessionId ? hostOf(sessionsRef.current[target.sessionId]) : (target.host ?? "local");
    let last = "Voice input is not available on this host.";
    for (const host of voiceHostOrder(now, own)) {
      if (!(await hostVoice(host))) continue;
      const reply = await ask({ op: "voice.transcribe", data, mime: audio.type, host }, 2 * 60_000);
      if (!reply.error) return String(reply.text ?? "");
      last = String(reply.error);
      if (reply.code !== "no-transcriber") break;
      voiceHosts.current.delete(host);
    }
    throw new Error(last);
  };

  const attachmentUrl = (sessionId: string, a: Attachment): Promise<string> => {
    const key = `${sessionId}\n${a.id}`;
    let url = thumbs.get(key);
    if (!url) {
      url = ask({ op: "attach.get", sessionId, id: a.id }, 2 * 60_000).then((reply) => {
        if (reply.error || typeof reply.data !== "string") throw new Error(reply.error ?? "No data.");
        return URL.createObjectURL(base64ToBlob(reply.data, reply.mime || a.mime));
      });
      url.catch(() => thumbs.delete(key));
      thumbs.set(key, url);
    }
    return url;
  };

  const readFile = async (sessionId: string, path: string): Promise<FileRead> => {
    const reply = await ask({ op: "file.get", sessionId, path }, 2 * 60_000);
    if (reply.error || typeof reply.data !== "string") return { error: fileError(reply) };
    const blob = base64ToBlob(reply.data, "application/octet-stream");
    return {
      name: typeof reply.name === "string" && reply.name ? reply.name : "file",
      path: typeof reply.path === "string" ? reply.path : path,
      data: new Uint8Array(await blob.arrayBuffer()),
    };
  };

  const agentChat = state.route.page === "agent" ? (state.agents.find((a) => a.id === (state.route as { id: string }).id)?.chat ?? null) : null;
  const slackWork = state.route.page === "slack" ? state.route.work : undefined;
  const routeId =
    state.route.page === "session" || state.route.page === "review"
      ? state.route.id
      : slackWork && state.sessions[slackWork]
        ? slackWork
        : agentChat && state.sessions[agentChat]
          ? agentChat
          : null;
  const routeHost = routeId ? hostOf(state.sessions[routeId]) : "local";
  const online = routeId ? hostOnline(state, routeHost) : false;
  const loaded = routeId ? historyLoaded(state, routeId) : false;
  useEffect(() => {
    if (routeId && !loaded) opened.current.delete(routeId);
    if (!routeId || !online || opened.current.has(routeId)) return;
    opened.current.add(routeId);
    post({ op: "session.open", sessionId: routeId });
    post({ op: "changes.get", sessionId: routeId });
  }, [routeId, online, state.hostEpoch]);

  const [nav, setNav] = useState<{ key: string; index: number }>(() => history.state?.yard ?? { key: crypto.randomUUID?.() ?? String(Date.now()), index: 0 });
  const tipKey = `yard.history.${nav.key}`;
  const [tip, setTip] = useState(() => Math.max(nav.index, Number(sessionStorage.getItem(tipKey)) || 0));
  const hash = routeHash(state.route);
  useEffect(() => {
    if (state.restore) return;
    if (location.hash === hash) {
      if (!history.state?.yard) history.replaceState({ yard: nav }, "", hash);
      return;
    }
    const shown = parseHash(location.hash);
    const stale =
      !location.hash ||
      (shown.page === "session" && !state.sessions[shown.id]) ||
      !!mateOfSlackRoute(shown, state.slackInbox, state.agents, state.slack?.agentApps);
    if (stale) {
      history.replaceState({ yard: nav }, "", hash);
    } else {
      const next = { ...nav, index: nav.index + 1 };
      history.pushState({ yard: next }, "", hash);
      sessionStorage.setItem(tipKey, String(next.index));
      setNav(next);
      setTip(next.index);
    }
  }, [hash, state.restore]);
  useEffect(() => {
    const navigate = () => {
      const entry = history.state?.yard;
      if (entry?.key === nav.key) {
        setNav(entry);
      } else {
        const next = { key: crypto.randomUUID?.() ?? String(Date.now()), index: 0 };
        history.replaceState({ yard: next }, "", location.href);
        setNav(next);
        setTip(0);
      }
      dispatch({ t: "route", route: parseHash(location.hash) });
    };
    window.addEventListener("popstate", navigate);
    return () => window.removeEventListener("popstate", navigate);
  }, [nav.key]);

  const unknownEngines = state.connected
    ? ["local", ...state.hosts.map((h) => h.id)].filter((h) => hostOnline(state, h) && state.host[h] && !state.engines[h]).join(" ")
    : "";
  useEffect(() => {
    for (const h of unknownEngines.split(" ").filter(Boolean)) post(onHost(h, { op: "engines.status" }));
  }, [unknownEngines]);

  const saveAutomation = async (host: string, automation: Partial<Automation>) => {
    const reply = await ask(onHost(host, { op: "automation.save", automation }), 30_000);
    return reply.error || !reply.automation ? { error: reply.error ?? "The automation was not saved." } : { automation: reply.automation as Automation };
  };
  const killProc = async (sessionId: string, pid: number, start: number | undefined, signal: "term" | "kill", tree: boolean) => {
    const reply = await ask({ op: "session.kill", sessionId, pid, start, signal, tree }, 30_000);
    return reply.error ? { error: reply.error as string, hostId: reply.hostId as string | undefined } : (reply as KillReply);
  };
  const runAutomation = async (host: string, id: string) => {
    const reply = await ask(onHost(host, { op: "automation.run", id, force: true }), 5 * 60_000);
    return reply.error ? { error: reply.error as string } : { outcome: reply.outcome, sessionId: reply.sessionId, reason: reply.reason };
  };

  const actions = useMemo<Actions>(
    () => ({
      askAgent: async (agentId, text, attachments) => {
        const reply = await ask({ op: "agent.ask", agentId, text, attachments }, 60_000);
        if (reply.op !== "created" || typeof reply.sessionId !== "string") return { error: reply.error ?? "The message was not sent." };
        dispatch({ t: "route", route: { page: "agent", id: agentId } });
        return { sessionId: reply.sessionId };
      },
      saveAgent: async (agent) => {
        const reply = await ask({ op: "agent.save", agent }, 30_000);
        return reply.error || !reply.agent ? { error: reply.error ?? "The agent was not saved." } : { agent: reply.agent as Agent };
      },
      deleteAgent: async (id) => {
        const reply = await ask({ op: "agent.delete", id }, 30_000);
        return reply.error ? { error: reply.error as string } : {};
      },
      agentSeen: (id) => post({ op: "agent.seen", agentId: id }),
      newAgent: async (choice) => {
        const reply = await ask({ op: "agent.new", ...choice }, 30_000);
        if (reply.error || !reply.agent) return { error: reply.error ?? "No agent was made." };
        dispatch({ t: "route", route: { page: "agent", id: reply.agent.id } });
        return { agent: reply.agent as Agent };
      },
      answerRequest: (id, part, allow) => post({ op: "agent.request", id, part, allow }),
      slackAppPeople: (agentId, cursor) => ask({ op: "slack.app.people", agentId, cursor }, 60_000),
      slackApp: async (op, fields) => {
        const reply = await ask({ ...fields, op }, 60_000);
        return reply.error ? { error: reply.error as string } : { slack: reply.slack as SlackView };
      },
      go: (route) => dispatch({ t: "route", route }),
      listSkills: async (host, cwd) => {
        const reply = await ask(onHost(host, { op: "skills.list", cwd }), 10_000);
        return Array.isArray(reply.skills) ? (reply.skills as PromptSkill[]) : [];
      },
      dismissError: () => dispatch({ t: "dismiss" }),
      create: (input) => post({ op: "session.create", ...input }),
      post,
      onTerm: (listener) => {
        termListeners.current.add(listener);
        return () => termListeners.current.delete(listener);
      },
      send: (sessionId, text, attachments) => {
        const session = sessionsRef.current[sessionId];
        if (session) rememberSession(session);
        post(attachments?.length ? { op: "session.send", sessionId, text, attachments } : { op: "session.send", sessionId, text });
      },
      upload,
      transcribe,
      voiceReady,
      voiceSettings,
      attachmentUrl,
      readFile,
      setModel: (sessionId, model, effort) => {
        const session = sessionsRef.current[sessionId];
        if (session) rememberSession({ ...session, model, effort });
        post({ op: "session.setModel", sessionId, model, effort });
      },
      setServiceTier: (sessionId, serviceTier) => post({ op: "session.setServiceTier", sessionId, serviceTier }),
      setPermission: (sessionId, permission) => post({ op: "session.setPermission", sessionId, permission }),
      handoff: (sessionId, engine, model, effort, account) => post({ op: "session.handoff", sessionId, engine, model, effort, account }),
      handoffToHost: async ({ sessionId, host, cwd, base, ...model }) => {
        const reply = await ask({ op: "session.handoff", sourceSessionId: sessionId, destination: { host, cwd, base }, ...model }, 6 * 60_000);
        if (reply.op !== "created" || typeof reply.sessionId !== "string") {
          const error = reply.error ?? "Could not confirm the handover. Check the destination before trying again.";
          return { error: /unknown op|missing `engine`|missing `sessionId`/.test(error) ? "Update Crew on both hosts to hand over between them." : error };
        }
        dispatch({ t: "server", msg: reply });
        return {};
      },
      linkSession: (sessionId, parent) => post({ op: "session.link", sessionId, parent }),
      unlinkHandover: (sessionId) => post({ op: "session.link", sessionId, parent: null, unlinkHandover: true }),
      interrupt: (sessionId) => post({ op: "session.interrupt", sessionId }),
      loadPressure: (host, before) => {
        dispatch({ t: "pressureLoading", host });
        post({ op: "host.pressure", host, before });
      },
      connectorResolve: (sessionId, requestId, service, outcome) => post({ op: "connector.resolve", sessionId, requestId, service, outcome }),
      designAccounts: async (sessionId) => {
        const reply = await ask({ op: "design.accounts", sessionId }, 30_000);
        if (reply.error || !Array.isArray(reply.accounts)) return { error: reply.error ?? "The accounts did not load." };
        return { accounts: reply.accounts as DesignAccount[], suggested: reply.suggested ?? null, last: reply.last ?? null };
      },
      startDesign: async (sessionId, brief, account, requestId, remember = true) => {
        const reply = await ask({ op: "design.start", sessionId, account, remember, ...brief, ...(requestId ? { requestId } : {}) }, 120_000);
        return reply.op === "created" && typeof reply.sessionId === "string"
          ? { sessionId: reply.sessionId }
          : { error: reply.error ?? "The design did not start." };
      },
      declineDesign: (sessionId, requestId) => post({ op: "design.decline", sessionId, requestId }),
      continueDesign: async (sessionId, account) => {
        const reply = await ask({ op: "design.continue", sessionId, account }, 120_000);
        return reply.op === "created" && typeof reply.sessionId === "string"
          ? { sessionId: reply.sessionId }
          : { error: reply.error ?? "The design did not continue." };
      },
      pickDesign: async (sessionId, direction, round) => {
        const reply = await ask({ op: "design.pick", sessionId, direction, round }, 30_000);
        return reply.op === "design.picked" ? {} : { error: reply.error ?? "The pick did not go through." };
      },
      designFrame: async (sessionId, round, name) => {
        const reply = await ask({ op: "design.frame", sessionId, round, name }, 30_000);
        return typeof reply.html === "string" ? { html: reply.html } : { error: reply.error ?? "The frame did not load." };
      },
      approve: (sessionId, requestId, decision, answers) => {
        dispatch({ t: "deciding", sessionId, requestId });
        post(answers ? { op: "session.approve", sessionId, requestId, decision, answers } : { op: "session.approve", sessionId, requestId, decision });
      },
      loadChanges: (sessionId) => post({ op: "changes.get", sessionId }),
      startNow: (sessionId) => post({ op: "session.startNow", sessionId }),
      remove: (sessionId, removeWorktree) =>
        post(removeWorktree ? { op: "session.delete", sessionId, removeWorktree: true } : { op: "session.delete", sessionId }),
      loadBranches: (cwd, host) => post(host === "local" ? { op: "git.branches", cwd } : { op: "git.branches", cwd, host }),
      listDirs: (path, host) => post(host === "local" ? { op: "fs.dirs", path } : { op: "fs.dirs", path, host }),
      refreshUsage: async (host, engine, account) => {
        const reply = await ask(onHost(host, { op: "usage.refresh", engine, account }), 65_000);
        return reply.error ? { error: String(reply.error) } : {};
      },
      resetUsage: async (host, engine, account, id) => {
        const reply = await ask(onHost(host, id ? { op: "usage.reset", engine, account, id } : { op: "usage.reset", engine, account }), 150_000);
        return reply.error ? { error: String(reply.error) } : { outcome: typeof reply.outcome === "string" ? reply.outcome : undefined };
      },
      loadPr: (sessionId) => post({ op: "pr.get", sessionId, linkOnly: true }),
      loadReview: (sessionId) =>
        ask({ op: "pr.review", sessionId }, 90_000).then((r) =>
          r.review ? { review: r.review } : { error: String(r.error ?? "The pull request could not be read.") },
        ),
      writeStory: (sessionId) =>
        ask({ op: "pr.story", sessionId }, 300_000).then((r) =>
          r.story ? { story: r.story } : { error: String(r.error ?? "The story could not be written.") },
        ),
      mergePr: (sessionId, number, method) =>
        ask({ op: "pr.merge", sessionId, number, method }, 60_000).then((r) => (r.ok ? { ok: true } : { error: String(r.error ?? "The merge failed.") })),
      approvePr: (sessionId, number) =>
        ask({ op: "pr.approve", sessionId, number }, 60_000).then((r) => (r.ok ? { ok: true } : { error: String(r.error ?? "The approval failed.") })),
      createdPrs: async (sessionId) => {
        const reply = await ask({ op: "pr.created", sessionId }, 10_000);
        return Array.isArray(reply.links) ? reply.links : { error: reply.error ?? "Pull requests could not be read." };
      },
      loadProcs: (sessionId) => post({ op: "session.procs", sessionId }),
      killProc,
      peekPr: (sessionId, url) => prPeeks.get(peekKey(sessionId, url), () => ask({ op: "pr.peek", sessionId, url }, 40_000).then(peekResult)),
      addHost: (input) => post({ op: "host.add", ...input }),
      removeHost: (hostId) => post({ op: "host.remove", hostId }),
      installHost: (hostId) => post({ op: "host.install", hostId }),
      saveAutomation,
      runAutomation,
      deleteAutomation: (host, id) => post(onHost(host, { op: "automation.delete", id })),
      rename: async (sessionId, title) => {
        const reply = await ask({ op: "session.rename", sessionId, title }, 10_000);
        return reply.op === "session.renamed" ? {} : { error: reply.error ?? "Couldn’t rename the session." };
      },
      setPinned: (sessionId, pinned) => post({ op: "session.update", sessionId, pinned }),
      unqueue: (sessionId, id, drop) => post(drop ? { op: "session.unqueue", sessionId, id, drop: true } : { op: "session.unqueue", sessionId, id }),
      steerQueued: (sessionId, id) => post({ op: "session.steer", sessionId, id }),
      setArchived: (sessionId, archived) => post({ op: "session.update", sessionId, archived }),
      setGroup: (sessionId, group) => post({ op: "session.update", sessionId, group }),
      place: (sessionId, update) => post({ op: "session.update", sessionId, ...update }),
      login: (host, engine, account) => post(onHost(host, { op: "login.start", engine, account })),
      loginCode: (host, engine, code, account) => post(onHost(host, { op: "login.code", engine, code, account })),
      loginChoose: (host, provider, method, account) => post(onHost(host, { op: "login.choose", engine: "opencode", provider, method, account })),
      listClaudeSessions: (host) => post(onHost(host, { op: "claude.sessions" })),
      importClaudeSession: (host, claudeSessionId) => {
        dispatch({ t: "server", msg: { op: "import.started" } });
        post(onHost(host, { op: "session.import", claudeSessionId }));
      },
      clearImportError: () => dispatch({ t: "server", msg: { op: "import.started" } }),
      loginCancel: (host, engine, account) => post(onHost(host, { op: "login.cancel", engine, account })),
      addAccount: (host, engine, name) => post(onHost(host, { op: "account.add", engine, name })),
      removeAccount: (host, id) => post(onHost(host, { op: "account.remove", id })),
      mcpStatus: (host, engine, account = "default") => {
        dispatch({ t: "server", msg: { op: "mcp.loading", host, engine, account } });
        post(onHost(host, { op: "mcp.status", engine, account }));
      },
      mcpAuth: (host, engine, account, server) => {
        dispatch({ t: "server", msg: { op: "mcp.auth", host, engine, account, server, state: "starting" } });
        post(onHost(host, { op: "mcp.auth", engine, account, server }));
      },
      mcpCallback: (host, engine, account, server, url) => {
        dispatch({ t: "server", msg: { op: "mcp.auth", host, engine, account, server, state: "sending" } });
        post(onHost(host, { op: "mcp.callback", engine, account, server, url }));
      },
      mcpReconnect: (host, engine, account, server) => {
        dispatch({ t: "server", msg: { op: "mcp.loading", host, engine, account } });
        post(onHost(host, { op: "mcp.reconnect", engine, account, server }));
      },
      mcpAdd: (host, engine, account, name, url) => {
        dispatch({ t: "server", msg: { op: "mcp.change", host, engine, account, name, state: "adding" } });
        post(onHost(host, { op: "mcp.add", engine, account, name, url }));
      },
      mcpRemove: (host, engine, account, server) => {
        dispatch({ t: "server", msg: { op: "mcp.change", host, engine, account, name: server, state: "removing" } });
        post(onHost(host, { op: "mcp.remove", engine, account, server }));
      },
      mcpChangeClear: (host, engine, account, name) => dispatch({ t: "server", msg: { op: "mcp.change", host, engine, account, name, state: null } }),
      mcpAuthClear: (host, engine, account, server) => dispatch({ t: "server", msg: { op: "mcp.auth", host, engine, account, server, state: null } }),
      slack: (op, fields = {}) => post({ ...fields, op }),
      slackLoad: (team, channel, opts = {}) => {
        dispatch({ t: "server", msg: { op: "slack.inbox.loading", team, channel, thread: opts.thread } });
        post(
          inboxOp({
            op: "slack.inbox.messages",
            team,
            channel,
            ...(opts.before ? { before: opts.before } : {}),
            ...(opts.thread ? { thread: opts.thread } : {}),
          }),
        );
      },
      slackRead: (team, channel, ts) => post(inboxOp({ op: "slack.inbox.read", team, channel, ts })),
      slackSend: async (team, channel, text, thread, mentions, people) => {
        const reply = await ask(
          inboxOp({
            op: "slack.inbox.send",
            team,
            channel,
            text,
            ...(thread ? { thread } : {}),
            ...(mentions?.length ? { mentions } : {}),
            ...(people?.length ? { people } : {}),
          }),
          30_000,
        );
        return reply.error ? { error: reply.error as string } : {};
      },
      slackFile: (team, channel, ts, id, thumb) => {
        const key = `${slackFrom.current ?? ""}/${team}/${channel}/${id}/${thumb ? "t" : "f"}`;
        let p = slackFiles.current.get(key);
        if (!p) {
          p = ask(inboxOp({ op: "slack.inbox.file", team, channel, ts, id, thumb }), 5 * 60_000).then((reply) => {
            if (reply.error || typeof reply.data !== "string") {
              slackFiles.current.delete(key);
              return { error: (reply.error as string | undefined) ?? "Slack did not send the file." };
            }
            const mime = (reply.mime as string | undefined) || "application/octet-stream";
            return { url: URL.createObjectURL(base64ToBlob(reply.data, mime)), mime };
          });
          slackFiles.current.set(key, p);
        }
        return p;
      },
      slackUpload: async (team, channel, files, text, thread, mentions, people) => {
        const big = files.map((f) => tooLarge(f.size)).find(Boolean);
        if (big) return { error: big };
        const sent = await Promise.all(files.map(async (f) => ({ name: f.name, mime: f.type, data: await fileToBase64(f) })));
        const reply = await ask(
          inboxOp({
            op: "slack.inbox.upload",
            team,
            channel,
            files: sent,
            text,
            ...(thread ? { thread } : {}),
            ...(mentions?.length ? { mentions } : {}),
            ...(people?.length ? { people } : {}),
          }),
          10 * 60_000,
        );
        return reply.error ? { error: reply.error as string } : {};
      },
      slackFavorite: (team, channel, on) => post(inboxOp({ op: "slack.inbox.favorite", team, channel, on })),
      slackMute: (team, channel, on, ifUnset) => post(inboxOp({ op: "slack.inbox.mute", team, channel, on, ifUnset })),
      slackPeople: async () => {
        const reply = await ask(inboxOp({ op: "slack.inbox.people" }), 30_000);
        return reply.error ? [] : ((reply.people as SlackPerson[] | undefined) ?? []);
      },
      slackNames: async (ids, agentId) => {
        if (!ids.length) return {};
        const reply = await ask({ op: "slack.people", ids, ...(agentId ? { agentId } : {}) }, 30_000);
        return reply.error ? {} : ((reply.people as Record<string, string> | undefined) ?? {});
      },
      slackSearch: async (query) => {
        const reply = await ask(inboxOp({ op: "slack.inbox.search", query }), 10_000);
        return Array.isArray(reply.matches) ? (reply.matches as SlackSearchHit[]) : [];
      },
      slackOpenThread: async (team, channel) => {
        const reply = await ask(inboxOp({ op: "slack.inbox.openThread", team, channel }), 120_000);
        return reply.error ? { error: reply.error as string } : {};
      },
      slackSyncSeen: () => post(inboxOp({ op: "slack.inbox.sync.seen" })),
      slackSyncRetry: () => post(inboxOp({ op: "slack.inbox.sync.retry" })),
      slackChannels: async () => {
        const reply = await ask(inboxOp({ op: "slack.inbox.channels" }), 60_000);
        return reply.error ? { error: reply.error as string } : { channels: reply.channels as SlackChannel[] };
      },
      slackImport: async (channel, on) => {
        const reply = await ask(inboxOp({ op: "slack.inbox.import", channel, on }), 30_000);
        return reply.error ? { error: reply.error as string } : {};
      },
      slackAutoImport: async (on) => {
        const reply = await ask(inboxOp({ op: "slack.inbox.autoImport", on }), 60_000);
        return reply.error ? { error: reply.error as string } : {};
      },
      slackReact: async (team, channel, ts, name, add) => {
        const reply = await ask(inboxOp({ op: "slack.inbox.react", team, channel, ts, name, add }), 30_000);
        return reply.error ? { error: reply.error as string } : {};
      },
      openMermaid: async (sessionId, path) => {
        const reply = await ask({ op: "mermaid.openFile", sessionId, path }, 15_000);
        return reply.id ? { id: String(reply.id) } : { error: reply.error ?? "The diagram could not be opened." };
      },
      openMarkdown: async (sessionId, path) => {
        const reply = await ask({ op: "markdown.open", sessionId, path }, 15_000);
        return typeof reply.id === "string" ? reply.id : undefined;
      },
      readMarkdown: async (sessionId, path) => {
        const reply = await ask({ op: "markdown.get", sessionId, path }, 15_000);
        return typeof reply.text === "string" ? { text: reply.text } : { error: reply.error ?? "The Markdown file could not be read." };
      },
      saveMarkdown: async (sessionId, path, base, text) => {
        const reply = await ask({ op: "markdown.save", sessionId, path, base, text }, 15_000);
        return reply.op === "markdown.saved" ? {} : { error: reply.error ?? "The Markdown file could not be saved." };
      },
      mermaidBoard: async ({ sessionId, id }, graph) => {
        const reply = await ask({ op: "mermaid.toBoard", sessionId, id, graph }, 15_000);
        return reply.id ? { id: String(reply.id) } : { error: reply.error ?? "The board could not be created." };
      },
      loadArtifact: async (sessionId, id, version) => {
        const reply = await ask({ op: "artifact.get", sessionId, id, ...version }, 15_000);
        return reply.artifact ? { artifact: reply.artifact as Artifact } : { error: reply.error ?? "The artifact did not load." };
      },
      editArtifact: async ({ sessionId, id, revision }, patch, options) => {
        const reply = await ask({ op: "artifact.edit", sessionId, id, revision, patch, ...options }, 30_000);
        return reply.error ? { error: String(reply.error) } : {};
      },
      widget: (sessionId, id) => {
        const key = `${sessionId}\n${id}`;
        let p = widgets.get(key);
        if (!p) {
          p = ask({ op: "widget.get", sessionId, id }, 60_000).then((r) =>
            r.widget ? { widget: r.widget as WidgetRecord } : { error: r.error ?? "The widget did not load." },
          );
          p.then((r) => r.error && widgets.delete(key));
          widgets.set(key, p);
        }
        return p;
      },
      widgetCall: (sessionId, id, tool, args, allowNotionEmbed) =>
        ask({ op: "widget.call", sessionId, id, tool, arguments: args, ...(allowNotionEmbed ? { allowNotionEmbed: true } : {}) }, 150_000).then((r) =>
          r.error ? { error: String(r.error) } : { result: r.result },
        ),
    }),
    [],
  );

  return { state, actions, navigation: { back: nav.index > 0, forward: nav.index < tip } };
}
