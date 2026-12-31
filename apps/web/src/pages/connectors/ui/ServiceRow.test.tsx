import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { type ConnectorAccount, type Service, targetFor } from "@/entities/connector";
import type { Actions, State } from "@/entities/yard";
import type { McpServer } from "@/shared/api";
import type { Ask } from "../model/flow";
import { ServiceRow } from "./ServiceRow";

const claude: ConnectorAccount = { engine: "claude", account: "default", name: "Default", engineName: "Claude" };
const codex: ConnectorAccount = { engine: "codex", account: "default", name: "Default", engineName: "Codex" };
const linear = (status: McpServer["status"]): Service => ({
  id: "linear",
  name: "Linear",
  about: "",
  known: { id: "linear", name: "Linear", about: "", url: "https://mcp.linear.app/mcp" } as Service["known"],
  entries: [{ account: codex, server: { name: "linear", source: "user", status } as McpServer }],
});
const ask = { requestId: "r1", id: "linear", name: "Linear", session: { id: "s1", title: "TEST-check the ticket" } } as Ask;
const render = (service: Service, asks: Ask[]) => {
  const accounts = [claude, codex];
  const targets = accounts.map((a) => targetFor(service, a)).filter((t) => t?.kind === "add" || t?.kind === "auth") as never[];
  const none = () => {};
  const props = {
    onSession: none,
    onConnect: none,
    onOpen: none,
    onReconnect: none,
    onPick: none,
    onContinue: none,
    onRetry: none,
    onSkip: none,
    onClose: none,
  };
  return renderToStaticMarkup(
    <ServiceRow {...props} service={service} accounts={accounts} asks={asks} targets={targets} state={{} as State} actions={{} as Actions} host="local" />,
  );
};

describe("a service's row", () => {
  test("a service in use offers no Connect until a session asks for it on an account without it", () => {
    expect(render(linear("connected"), [])).not.toContain('aria-label="Connect Linear"');
    const asked = render(linear("connected"), [ask]);
    expect(asked).toContain("TEST-check the ticket");
    expect(asked).toContain('aria-label="Connect Linear"');
  });

  test("a service that fails on one account keeps Retry and can still be connected on the account that asks", () => {
    const broken = render(linear("failed"), [ask]);
    expect(broken).toContain('aria-label="Retry Linear"');
    expect(broken).toContain('aria-label="Connect Linear"');
    expect(render(linear("failed"), [])).not.toContain('aria-label="Connect Linear"');
  });
});
