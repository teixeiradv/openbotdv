import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import type { AgentSummary, ConversationReadState } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { z } from "zod";
import { openBotToolFailure, openBotToolResult } from "./routine-tools";
import { type ToolOperationFailed, toolStep } from "./tool-operation";
import { unknownAgentMessage } from "./unknown-agent";

export const MARK_AGENTS_READ_TOOL = "mark_agents_read";

export const markAgentsReadToolSchema = z.strictObject({
  agentIds: z
    .array(z.string().trim().min(1).max(INPUT_LIMITS.identifier))
    .min(1)
    .max(INPUT_LIMITS.hostAgents)
    .optional(),
});

export interface MarkAgentsReadTarget {
  agents: readonly AgentSummary[];
  ownerReaderIds: readonly string[];
  markAllRead(agentId: string, readerId: string): Effect.Effect<ConversationReadState, ToolOperationFailed>;
}

export const handleMarkAgentsReadTool = Effect.fn("MarkAgentsReadTool.handle")(function* (
  args: unknown,
  target: MarkAgentsReadTarget,
) {
  const { agentIds } = yield* toolStep(() => markAgentsReadToolSchema.parse(args ?? {}));
  if (target.ownerReaderIds.length === 0)
    return openBotToolFailure("The owner of this OpenBot is not known yet, so their chats cannot be marked read.");
  const known = new Set(target.agents.map((agent) => agent.id));
  const unknown = agentIds?.find((agentId) => !known.has(agentId));
  if (unknown !== undefined) return openBotToolFailure(unknownAgentMessage(unknown, target.agents));
  const selected = agentIds ? [...new Set(agentIds)] : target.agents.map((agent) => agent.id);
  const marked: { agentId: string; unreadCount: number }[] = [];
  for (const agentId of selected) {
    let unreadCount = 0;
    for (const readerId of target.ownerReaderIds) {
      const state = yield* target.markAllRead(agentId, readerId);
      unreadCount = Math.max(unreadCount, state.unreadCount);
    }
    marked.push({ agentId, unreadCount });
  }
  return openBotToolResult({ markedAgents: marked.length, agents: marked });
});
