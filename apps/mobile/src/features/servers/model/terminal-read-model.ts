import type { TerminalReadDetail } from "@openbot/contracts/ipc";
import type { QueryScope } from "@/features/workspace/model/query-keys";

export const TERMINAL_READ_REFRESH_INTERVAL_MS = 5_000;

export function terminalListQueryKey(scope: QueryScope, serverId: string) {
  return ["terminal-read-list", ...scope, serverId] as const;
}

export function terminalDetailQueryKey(scope: QueryScope, serverId: string, agentId: string) {
  return ["terminal-read-detail", ...scope, serverId, agentId] as const;
}

export function detailForRequestedTerminal(
  detail: TerminalReadDetail | null | undefined,
  requestedAgentId: string | null | undefined,
): TerminalReadDetail | null {
  return detail && detail.agentId === requestedAgentId ? detail : null;
}
