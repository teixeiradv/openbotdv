import { type AgentDefaults, agentAutomationAllowed } from "@openbot/contracts/ipc";
import {
  type EnqueueIphoneInstructionInput,
  type IphoneInstructionQueueResult,
  type IphoneInstructionV1,
  isIphoneInstructionV1,
} from "@openbot/contracts/iphone-instruction-v1";

export interface IphoneInstructionQueueDependencies {
  agentDefaults: AgentDefaults;
  findAgent: (agentId: string) => { allowAutomation?: boolean | undefined } | null;
  enqueue: (instruction: IphoneInstructionV1) => { id: string; expiresAt: number };
}

export function queueIphoneInstructionForAgent(
  input: EnqueueIphoneInstructionInput,
  dependencies: IphoneInstructionQueueDependencies,
): IphoneInstructionQueueResult {
  if (!isIphoneInstructionV1(input.instruction)) return { ok: false, reason: "unavailable" };
  const agent = dependencies.findAgent(input.agentId);
  if (!agent) return { ok: false, reason: "agent_not_found" };
  if (!agentAutomationAllowed(agent, dependencies.agentDefaults)) return { ok: false, reason: "automation_disabled" };
  try {
    const receipt = dependencies.enqueue(input.instruction);
    return { ok: true, id: receipt.id, expiresAt: receipt.expiresAt };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}
