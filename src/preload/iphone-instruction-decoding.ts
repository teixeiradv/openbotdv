import type { IphoneInstructionQueueResult } from "@openbot/contracts/iphone-instruction-v1";
import { isDynamicRecord, isString } from "@openbot/contracts/runtime-values";

export function decodeIphoneInstructionQueueResult(value: unknown): IphoneInstructionQueueResult {
  if (!isDynamicRecord(value)) throw new Error("Invalid iPhone instruction result.");
  if (value.ok === true) {
    if (
      Object.keys(value).length !== 3 ||
      !isString(value.id) ||
      value.id.length === 0 ||
      typeof value.expiresAt !== "number" ||
      !Number.isSafeInteger(value.expiresAt)
    )
      throw new Error("Invalid iPhone instruction result.");
    return { ok: true, id: value.id, expiresAt: value.expiresAt };
  }
  if (
    Object.keys(value).length !== 2 ||
    value.ok !== false ||
    (value.reason !== "agent_not_found" && value.reason !== "automation_disabled" && value.reason !== "unavailable")
  )
    throw new Error("Invalid iPhone instruction result.");
  return { ok: false, reason: value.reason };
}
