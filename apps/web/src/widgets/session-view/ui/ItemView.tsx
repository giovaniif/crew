import type { ReactNode } from "react";
import { AgentAvatar, originLabel } from "@/entities/agent";
import { Markdown } from "@/entities/message";
import { watchedNotice } from "@/entities/slack";
import { ApprovalCard, type OnDecide } from "@/features/approvals";
import { StepRow } from "@/features/tool-activity";
import type { Agent, Attachment, Item, TaskMark } from "@/shared/api";
import { hourOf } from "@/shared/lib";
import { FileDiff } from "./FileDiff";
import { QueueNotice } from "./QueueNotice";
import { SentAttachment } from "./SentAttachment";
import { TaskRef, TaskResult } from "./TaskResult";
import { UserBubble } from "./UserBubble";
import { WatchedNotice } from "./WatchedNotice";

export function ItemView(props: {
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
  joined?: ReactNode;
  hasTask?(id: string): boolean;
  onReply?(task: TaskMark): void;
}) {
  const { item, onDecide } = props;
  const openTask = (task: TaskMark) => (props.hasTask?.(task.id) ? props.onOpen : undefined);
  switch (item.kind) {
    case "user": {
      const origin = originLabel(item.origin);
      if (!item.attachments?.length && !origin && !item.task)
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
          {item.task && <TaskRef task={item.task} onOpen={openTask(item.task)} />}
          {item.attachments?.length ? (
            <div className="attachments attachments-sent">
              {item.attachments.map((a) => (
                <SentAttachment key={a.id} attachment={a} load={props.loadAttachment} />
              ))}
            </div>
          ) : null}
          {item.text && (notice ? <WatchedNotice notice={notice} names={props.names ?? {}} /> : <UserBubble text={item.text} />)}
          {!notice && item.at != null && <span className="msg-time bubble-time">{hourOf(item.at)}</span>}
          {props.joined}
        </div>
      );
    }
    case "note":
      return (
        <div className="note">
          {item.text}
          {props.link && (
            <button type="button" className="btn-text note-link" onClick={() => props.onOpen(props.link!)}>
              {item.task || props.mate ? "Open task" : "Open session"}
            </button>
          )}
          {props.joined}
        </div>
      );
    case "assistant":
      if (item.task) {
        const open = openTask(item.task);
        return <TaskResult task={item.task} text={item.text} names={props.names} onOpen={open} onReply={open && props.onReply} />;
      }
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
