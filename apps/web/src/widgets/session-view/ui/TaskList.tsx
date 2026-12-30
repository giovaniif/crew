import { useState } from "react";
import { needsOwner, type OpenTask, TASK_LABEL, taskTitle } from "@/entities/agent";
import type { SessionMeta } from "@/shared/api";
import { hourOf } from "@/shared/lib";

const SHOWN = 3;

const stateText = ({ session, state }: OpenTask) =>
  state === "limit" && session.claudeResumeAt ? `Goes on at ${hourOf(session.claudeResumeAt)}` : TASK_LABEL[state];

const MARK: Record<OpenTask["state"], string> = {
  approval: "needs_approval",
  connector: "needs_approval",
  design: "needs_approval",
  working: "running",
  background: "running",
  limit: "queued",
  line: "queued",
};

export function TaskList({
  tasks,
  disabled,
  onOpen,
  onStop,
}: {
  tasks: OpenTask[];
  disabled: boolean;
  onOpen(session: SessionMeta): void;
  onStop(session: SessionMeta): void;
}) {
  const [all, setAll] = useState(false);
  if (!tasks.length) return null;
  const shown = all ? tasks : tasks.slice(0, SHOWN);
  const more = tasks.length - SHOWN;
  return (
    <section className="mate-tasks" aria-label="Tasks">
      {shown.map((task) => {
        const title = taskTitle(task.session);
        return (
          <div key={task.session.id} className="mate-task">
            <button type="button" className="mate-task-open" title={`Open ${title}`} onClick={() => onOpen(task.session)}>
              <span className={`dot dot-${MARK[task.state]}`} />
              <span className="mate-task-title">{title}</span>
              <span className={needsOwner(task.state) ? "small warn mate-task-state" : "small muted mate-task-state"}>{stateText(task)}</span>
            </button>
            {!task.session.slackAccess && (
              <button type="button" className="btn-text mate-task-stop" aria-label={`Stop: ${title}`} disabled={disabled} onClick={() => onStop(task.session)}>
                Stop
              </button>
            )}
          </div>
        );
      })}
      {more > 0 && (
        <button type="button" className="btn-text mate-tasks-more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `${more} more`}
        </button>
      )}
    </section>
  );
}
