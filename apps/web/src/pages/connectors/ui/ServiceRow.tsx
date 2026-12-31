import {
  type ConnectorAccount,
  type ConnectTarget,
  displayName,
  entryFor,
  type Service,
  ServiceTile,
  shortError,
  targetFor,
  whereText,
} from "@/entities/connector";
import { Icon, OUT, Row } from "@/shared/ui";
import { originHost } from "../lib/originHost";
import type { Ask, FlowProps } from "../model/flow";
import { AccountMarks } from "./AccountMarks";
import { FlowPanel } from "./FlowPanel";

interface RowProps extends FlowProps {
  asks: Ask[];
  onSession(id: string): void;
  service: Service;
  accounts: ConnectorAccount[];
  targets: ConnectTarget[];
  onConnect(): void;
  onOpen(): void;
  onReconnect(target: ConnectTarget): void;
}

const aboutOf = (service: Service) => {
  const server = service.entries[0]?.server;
  if (service.about) return service.known?.note ? `${service.about} · ${service.known.note}` : service.about;
  return server ? [displayName(server).via, server.origin && originHost(server.origin)].filter(Boolean).join(" · ") : service.known?.note;
};

export function ServiceRow(props: RowProps) {
  const { service, accounts, flow, asks, targets } = props;
  const entries = accounts.map((a) => entryFor(service, a));
  const broken = entries.find((e) => e?.server.status === "failed");
  const connected = entries.some((e) => e?.server.status === "connected");
  const pending = entries.some((e) => e?.server.status === "pending");
  const retry = broken && targetFor(service, broken.account);
  const link = accounts.map((a) => targetFor(service, a)).find((t) => t?.kind === "open");
  const running = !!flow && flow.phase !== "done";
  const status = running ? null : broken ? "Not working" : pending ? "Connecting" : null;
  const where = connected ? whereText(service, accounts) : null;
  const unused = !broken && !connected && !pending;
  const wanted = asks.length > 0 && !retry;
  const offersConnect = (unused || wanted) && !flow && targets.length > 0;
  const onlyLinks = unused && !flow && !targets.length && link?.kind === "open";
  const about = [aboutOf(service), onlyLinks && "ChatGPT app"].filter(Boolean).join(" · ");
  return (
    <Row
      label={service.name}
      className="service-line"
      icon={<ServiceTile service={service} size="sm" />}
      title={service.name}
      openLabel={`Details of ${service.name}`}
      detail={broken?.server.error ? <span className="bad">{shortError(broken.server.error)}</span> : about}
      onOpen={props.onOpen}
      below={
        (flow || asks.length > 0) && (
          <>
            {asks.map((a) => (
              <span key={a.requestId} className="service-ask small">
                <span className="muted">Asked for by</span>
                <button type="button" className="btn-text" onClick={() => props.onSession(a.session.id)}>
                  {a.session.title}
                </button>
              </span>
            ))}
            {flow && <FlowPanel {...props} />}
          </>
        )
      }
    >
      {status && (
        <span className={`small service-status ${broken ? "bad" : "muted"}`} role="status">
          {status}
        </span>
      )}
      {!status && where && !running && <span className="small muted service-where">{where}</span>}
      {(connected || broken) && <AccountMarks service={service} accounts={accounts} />}
      {retry?.kind === "retry" && !flow && (
        <button type="button" className="btn" aria-label={`Retry ${service.name}`} onClick={() => props.onReconnect(retry)}>
          Retry
        </button>
      )}
      {offersConnect && (
        <button type="button" className={asks.length ? "btn-primary" : "btn"} onClick={props.onConnect} aria-label={`Connect ${service.name}`}>
          Connect
        </button>
      )}
      {onlyLinks && (
        <a className="btn" href={link.url} target="_blank" rel="noreferrer" aria-label={`Connect ${service.name} on ChatGPT`}>
          Open <Icon d={OUT} size={11} />
        </a>
      )}
    </Row>
  );
}
