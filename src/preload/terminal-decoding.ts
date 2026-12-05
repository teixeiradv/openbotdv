import {
  isTerminalExit,
  isTerminalOutput,
  isTerminalReadDetail,
  isTerminalReadSummary,
  isTerminalSnapshot,
  type TerminalExit,
  type TerminalOutput,
  type TerminalReadDetail,
  type TerminalReadSummary,
  type TerminalSnapshot,
} from "@openbot/contracts/ipc";

export function decodeTerminalSnapshot(value: unknown): TerminalSnapshot {
  if (!isTerminalSnapshot(value)) throw new Error("Invalid terminal snapshot.");
  const { agentId, cwd, data, seq, running } = value;
  return { agentId, cwd, data, seq, running };
}

export function decodeTerminalOutput(value: unknown): TerminalOutput | null {
  if (!isTerminalOutput(value)) return null;
  return { agentId: value.agentId, data: value.data, seq: value.seq };
}

export function decodeTerminalExit(value: unknown): TerminalExit | null {
  if (!isTerminalExit(value)) return null;
  return { agentId: value.agentId, exitCode: value.exitCode };
}

export function decodeTerminalReadList(value: unknown): TerminalReadSummary[] {
  if (!Array.isArray(value) || value.length > 200 || !value.every(isTerminalReadSummary))
    throw new Error("Invalid terminal read list.");
  return value;
}

export function decodeTerminalReadDetail(value: unknown): TerminalReadDetail | null {
  if (value === null) return null;
  if (!isTerminalReadDetail(value)) throw new Error("Invalid terminal read detail.");
  return value;
}
