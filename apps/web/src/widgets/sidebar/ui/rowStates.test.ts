import { expect, test } from "bun:test";
import states from "@crew/fixtures/row-states.json";
import type { State } from "@/entities/yard";
import type { Agent, SessionMeta } from "@/shared/api";
import { agentRowInfo } from "./AgentRow";

const session = (patch: object) => ({ id: "s", title: "t", status: "idle", host: "local", createdAt: 0, updatedAt: 0, ...patch }) as unknown as SessionMeta;

for (const c of states.mates) {
  test(`a mate: ${c.name}`, () => {
    const chat = c.chat && session({ ...c.chat, id: "chat", agent: "mate" });
    const all = [...(chat ? [chat] : []), ...c.tasks.map(session)];
    const sessions = Object.fromEntries(all.map((s) => [s.id, s]));
    const agent = { id: "mate", name: "Mate", about: "", chat: chat ? "chat" : null, ...c.agent } as unknown as Agent;
    const state = { sessions, agents: [agent], hosts: [], linkDown: {}, connected: true } as unknown as State;
    const seen = {
      seenAt: (id: string) => sessions[id].seenAt ?? 0,
      isUnread: (id: string) => !!sessions[id].unread,
      markRead() {},
      markUnread() {},
    };
    expect(agentRowInfo(state, agent, seen).mark).toBe(c.state as any);
  });
}
