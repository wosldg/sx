export type AgentStatus = "pending" | "running" | "completed" | "failed" | "cancelled";

export interface AgentTaskDetail {
  input?: string;
  output?: string;
  duration?: string;
  toolCall?: string;
  knowledgeRetrieval?: string;
}

export interface AgentTask {
  agentName: string;
  agentLabel: string;
  taskName: string;
  status: AgentStatus;
  progress: number;
  summary: string;
  reason?: string;
  result?: string;
  startedAt?: string;
  completedAt?: string;
  details?: AgentTaskDetail[];
}
