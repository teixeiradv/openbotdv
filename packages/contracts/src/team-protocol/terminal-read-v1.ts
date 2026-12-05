import {
  isTerminalReadDetail,
  isTerminalReadSummary,
  type TerminalReadDetail,
  type TerminalReadSummary,
} from "../ipc-terminal";
import { isDynamicRecord } from "../runtime-values";
import {
  adminRoute,
  count,
  empty,
  fields,
  identifier,
  list,
  nullable,
  type OptionalRouteCodec,
  string,
} from "./admin-wire";

export const TEAM_TERMINAL_READ_CAPABILITY = "terminal-read-v1";
export const TEAM_TERMINAL_READ_ROUTES = {
  list: "/v1/terminals/list",
  tail: "/v1/terminals/tail",
} as const;

export const TERMINAL_READ_LINE_LIMIT = 80;
export const TERMINAL_READ_TEXT_LIMIT = 16_384;
export const TERMINAL_READ_SUMMARY_LIMIT = 200;

const summaryFields = {
  agentId: identifier,
  title: string(256),
  cwd: string(4_096),
  running: (value: unknown) => {
    if (typeof value !== "boolean") throw new Error("Invalid terminal status.");
    return value;
  },
  updatedAt: nullable(count),
};
const summary = fields(summaryFields);
const detailFields = {
  agentId: identifier,
  title: string(256),
  cwd: string(4_096),
  running: (value: unknown) => {
    if (typeof value !== "boolean") throw new Error("Invalid terminal status.");
    return value;
  },
  updatedAt: nullable(count),
  lines: list(string(TERMINAL_READ_TEXT_LIMIT), TERMINAL_READ_LINE_LIMIT),
};
const detail = (value: unknown) => {
  if (!isTerminalReadDetail(value)) throw new Error("Invalid terminal detail.");
  return fields(detailFields)(value);
};

export const TEAM_TERMINAL_READ_CODECS: ReadonlyMap<string, OptionalRouteCodec> = new Map([
  [
    TEAM_TERMINAL_READ_ROUTES.list,
    adminRoute(empty, fields({ terminals: list(summary, TERMINAL_READ_SUMMARY_LIMIT) })),
  ],
  [TEAM_TERMINAL_READ_ROUTES.tail, adminRoute(fields({ agentId: identifier }), fields({ terminal: nullable(detail) }))],
]);

export type TeamTerminalReadSummary = TerminalReadSummary;
export type TeamTerminalReadDetail = TerminalReadDetail;

export function decodeTeamTerminalReadListResponse(value: unknown): { terminals: TerminalReadSummary[] } {
  const decoded = TEAM_TERMINAL_READ_CODECS.get(TEAM_TERMINAL_READ_ROUTES.list)?.response(200, value);
  if (!isDynamicRecord(decoded) || !Array.isArray(decoded.terminals))
    throw new Error("Invalid terminal list response.");
  const terminals: TerminalReadSummary[] = [];
  for (const item of decoded.terminals) {
    if (!isTerminalReadSummary(item)) throw new Error("Invalid terminal list response.");
    terminals.push(item);
  }
  return { terminals };
}

export function decodeTeamTerminalReadTailResponse(value: unknown): { terminal: TerminalReadDetail | null } {
  const decoded = TEAM_TERMINAL_READ_CODECS.get(TEAM_TERMINAL_READ_ROUTES.tail)?.response(200, value);
  if (!isDynamicRecord(decoded) || (decoded.terminal !== null && !isTerminalReadDetail(decoded.terminal)))
    throw new Error("Invalid terminal tail response.");
  return { terminal: decoded.terminal };
}
