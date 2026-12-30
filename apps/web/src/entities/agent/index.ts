export {
  AGENT_COLORS,
  AGENT_NAME_MAX,
  type AgentTone,
  agentChoice,
  agentOf,
  agentStatus,
  agentWhere,
  cleanName,
  conversationOf,
  handleFor,
  handleOf,
  hostChange,
  insertMention,
  isAgentConversation,
  isEarlierConversation,
  keptNote,
  leadingMention,
  matchAgents,
  mentionAt,
  moveNote,
  nameProblem,
  onHost,
  originLabel,
  relocated,
  runsOn,
} from "./lib/agents";
export { AGENT_FACES, avatarSvg, faceOf, isCustomColor, matePaint } from "./lib/faces";
export { agentHost } from "./lib/identity";
export { activePlaces, hasTasks } from "./lib/places";
export {
  isQuiet,
  isTaskOf,
  needsOwner,
  type OpenTask,
  openTasks,
  TASK_LABEL,
  type TaskConnector,
  type TaskState,
  taskConnectors,
  taskState,
  taskTitle,
} from "./lib/tasks";
export { threadTitle } from "./lib/threadTitle";
export { AgentAvatar } from "./ui/AgentAvatar";
