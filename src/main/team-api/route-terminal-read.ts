import { isTerminalReadDetail, isTerminalReadSummary } from "@openbot/contracts/ipc";
import {
  TEAM_TERMINAL_READ_CAPABILITY,
  TEAM_TERMINAL_READ_ROUTES,
  TERMINAL_READ_SUMMARY_LIMIT,
} from "@openbot/contracts/team-protocol/terminal-read-v1";
import { sourceText } from "@openbot/i18n/source";
import { redactText } from "@openbot/logging";
import { terminalReadLines } from "../terminal-read";
import type { TeamApiTerminalReads } from "./dependencies";
import { HttpError } from "./http-error";
import type { RouteOutcome, TeamApiRequestContext } from "./request-context";
import { readJson, requireAdmin, stringField } from "./request-helpers";

export async function routeTerminalRead(
  context: TeamApiRequestContext,
  terminals: TeamApiTerminalReads | undefined,
  hiddenAgentIds: ReadonlySet<string>,
): Promise<RouteOutcome> {
  const { method, url, capabilities, member, json } = context;
  if (
    method !== "POST" ||
    (url.pathname !== TEAM_TERMINAL_READ_ROUTES.list && url.pathname !== TEAM_TERMINAL_READ_ROUTES.tail)
  )
    return "unmatched";
  if (!terminals || !capabilities.has(TEAM_TERMINAL_READ_CAPABILITY))
    throw new HttpError(400, sourceText("error.team.terminalReadUnsupported"));
  requireAdmin(member);

  const body = await readJson(context.request);
  if (url.pathname === TEAM_TERMINAL_READ_ROUTES.list) {
    const listed = terminals
      .list()
      .filter((terminal) => !hiddenAgentIds.has(terminal.agentId))
      .map((terminal) => ({ ...terminal, title: redactText(terminal.title), cwd: redactText(terminal.cwd) }));
    if (listed.length > TERMINAL_READ_SUMMARY_LIMIT || !listed.every(isTerminalReadSummary))
      throw new HttpError(500, "Terminal list is unavailable.");
    return json(200, { terminals: listed });
  }

  const agentId = stringField(body, "agentId");
  if (hiddenAgentIds.has(agentId)) return json(200, { terminal: null });
  const found = terminals.tail(agentId);
  if (found === null) return json(200, { terminal: null });
  const safe = {
    ...found,
    title: redactText(found.title),
    cwd: redactText(found.cwd),
    lines: terminalReadLines(found.lines.join("\n")),
  };
  if (!isTerminalReadDetail(safe)) throw new HttpError(500, "Terminal output is unavailable.");
  return json(200, { terminal: safe });
}
