export const IPHONE_INSTRUCTION_V1 = {
  rotate: "/v1/iphone/token/rotate",
  enqueue: "/v1/iphone/instructions",
  claim: "/v1/iphone/instructions/claim",
  acknowledge: "/v1/iphone/instructions/ack",
} as const;

export const IPHONE_INSTRUCTION_TTL_MS = 10 * 60 * 1000;
export const IPHONE_INSTRUCTION_TEXT_LIMIT = 500;

export type IphoneInstructionV1 =
  | { kind: "open_app"; app: string }
  | { kind: "create_reminder"; title: string }
  | { kind: "play_media"; url: string }
  | { kind: "dictate_text"; prompt: string }
  | { kind: "send_message"; recipient: string; text: string; requiresConfirmation: true };

export interface EnqueueIphoneInstructionInput {
  agentId: string;
  instruction: IphoneInstructionV1;
}

export type IphoneInstructionQueueResult =
  | { ok: true; id: string; expiresAt: number }
  | { ok: false; reason: "agent_not_found" | "automation_disabled" | "unavailable" };

function validText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= IPHONE_INSTRUCTION_TEXT_LIMIT;
}

export function isIphoneInstructionV1(value: unknown): value is IphoneInstructionV1 {
  if (!isDynamicRecord(value)) return false;
  const data = value;
  if (data.kind === "open_app") return validText(data.app) && Object.keys(data).length === 2;
  if (data.kind === "create_reminder") return validText(data.title) && Object.keys(data).length === 2;
  if (data.kind === "play_media") {
    if (!validText(data.url) || Object.keys(data).length !== 2) return false;
    try {
      return new URL(data.url).protocol === "https:";
    } catch {
      return false;
    }
  }
  if (data.kind === "dictate_text") return validText(data.prompt) && Object.keys(data).length === 2;
  if (data.kind === "send_message")
    return (
      validText(data.recipient) &&
      validText(data.text) &&
      data.requiresConfirmation === true &&
      Object.keys(data).length === 4
    );
  return false;
}

import { isDynamicRecord } from "./runtime-values";
