import { Markdown } from "@/entities/message";
import type { TaskMark } from "@/shared/api";
import { Icon, REPLY } from "@/shared/ui";

export function TaskRef({ task, onOpen }: { task: TaskMark; onOpen?(id: string): void }) {
  const text = task.quote || task.title;
  const body = (
    <>
      {task.from && <strong className="task-ref-from">{task.from}</strong>}
      <span className="task-ref-text">{text}</span>
    </>
  );
  if (!onOpen) return <span className="task-ref">{body}</span>;
  return (
    <button type="button" className="task-ref" aria-label={`Open task: ${task.title}`} title={text} onClick={() => onOpen(task.id)}>
      {body}
    </button>
  );
}

export function TaskResult({
  task,
  text,
  names,
  onOpen,
  onReply,
}: {
  task: TaskMark;
  text: string;
  names?: Record<string, string>;
  onOpen?(id: string): void;
  onReply?(task: TaskMark): void;
}) {
  const kind = task.asks ? " task-result-asks" : task.failed ? " task-result-failed" : "";
  return (
    <div className={`task-result${kind}`}>
      <div className="mate-bubble">
        <TaskRef task={task} onOpen={onOpen} />
        <Markdown text={text} quotable names={names} />
      </div>
      {onReply && (
        <button type="button" className="btn-text task-reply" aria-label={`Reply to ${task.title}`} onClick={() => onReply(task)}>
          <Icon d={REPLY} size={12} />
          Reply
        </button>
      )}
    </div>
  );
}

export function ReplyingTo({ task, error, onCancel }: { task: TaskMark; error?: string; onCancel(): void }) {
  return (
    <div className="replying-to" role="status">
      <Icon d={REPLY} size={12} />
      <span className="task-ref-text">
        Replying to <strong>{task.quote || task.title}</strong>
      </span>
      {error && (
        <span className="error-line" role="alert">
          {error}
        </span>
      )}
      <button type="button" className="btn-text" aria-label="Cancel reply" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}
