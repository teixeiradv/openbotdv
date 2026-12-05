import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import { type EnqueueIphoneInstructionInput, isIphoneInstructionV1 } from "@openbot/contracts/iphone-instruction-v1";
import { isDynamicRecord, isString } from "@openbot/contracts/runtime-values";

export function parseEnqueueIphoneInstructionInput(value: unknown): EnqueueIphoneInstructionInput {
  if (!isDynamicRecord(value) || Object.keys(value).length !== 2) throw new Error("Invalid iPhone instruction input.");
  if (
    !isString(value.agentId) ||
    value.agentId.trim().length === 0 ||
    value.agentId.length > INPUT_LIMITS.identifier ||
    !isIphoneInstructionV1(value.instruction)
  )
    throw new Error("Invalid iPhone instruction input.");
  return { agentId: value.agentId, instruction: value.instruction };
}
