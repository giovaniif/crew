import { openTasks } from "@/entities/agent";
import { type Actions, hostOnline, type State } from "@/entities/yard";
import { type Agent, hostOf } from "@/shared/api";
import { TaskAsks } from "./TaskAsks";
import { TaskList } from "./TaskList";

export function MateTasks({ state, actions, agent }: { state: State; actions: Actions; agent: Agent }) {
  const tasks = openTasks(agent, state.sessions);
  if (!tasks.length) return null;
  return (
    <div className="mate-start-tasks">
      <TaskAsks state={state} actions={actions} tasks={tasks} />
      <TaskList
        tasks={tasks}
        disabled={!hostOnline(state, hostOf(tasks[0].session))}
        onOpen={(task) => actions.go({ page: "session", id: task.id })}
        onStop={(task) => actions.interrupt(task.id)}
      />
    </div>
  );
}
