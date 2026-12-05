import {
  isTerminalOpenInput,
  isTerminalResizeInput,
  isTerminalWriteInput,
  type TerminalOpenInput,
  type TerminalResizeInput,
  type TerminalWriteInput,
} from "@openbot/contracts/ipc";
import {
  decodeTeamTerminalReadListResponse,
  decodeTeamTerminalReadTailResponse,
  TEAM_TERMINAL_READ_CAPABILITY,
  TEAM_TERMINAL_READ_ROUTES,
} from "@openbot/contracts/team-protocol/terminal-read-v1";
import { sourceText } from "@openbot/i18n/source";
import type { IpcMainInvokeEvent } from "electron";
import { runCauseEffect } from "../../backend/effect-boundary";
import type { AgentTerminals } from "../agent-terminals";
import type { RemoteServerManager } from "../remote-server-manager";
import { authorizedHandler, type IpcGroupHandlers } from "./define-ipc-group";
import { scopedHandler, scopedQueryHandler } from "./scoped-handler";
import { requireString } from "./validation";

export interface TerminalIpcDependencies {
  terminals: Pick<AgentTerminals, "write" | "resize" | "list" | "tail"> & {
    open: OmitThisParameter<AgentTerminals["open"]>;
  };
  remoteServers: Pick<RemoteServerManager, "request" | "supportsCapability">;
  mainRendererId: () => number | null;
}

function decodeOpen(value: unknown): TerminalOpenInput {
  if (!isTerminalOpenInput(value)) throw new Error("Invalid terminal open input.");
  return { agentId: value.agentId, cols: value.cols, rows: value.rows };
}

function decodeResize(value: unknown): TerminalResizeInput {
  if (!isTerminalResizeInput(value)) throw new Error("Invalid terminal resize input.");
  return { agentId: value.agentId, cols: value.cols, rows: value.rows };
}

function decodeWrite(value: unknown): TerminalWriteInput {
  if (!isTerminalWriteInput(value)) throw new Error("Invalid terminal write input.");
  return { agentId: value.agentId, data: value.data };
}

export function terminalIpcHandlers({
  terminals,
  remoteServers,
  mainRendererId,
}: TerminalIpcDependencies): Pick<IpcGroupHandlers, "terminal"> {
  const fromMainRenderer = (event: IpcMainInvokeEvent) => {
    if (event.sender.id !== mainRendererId()) throw new Error("Rejected terminal IPC request outside the main window.");
  };
  const requireRemoteSupport = (serverId: string) => {
    if (!remoteServers.supportsCapability(serverId, TEAM_TERMINAL_READ_CAPABILITY))
      throw new Error(sourceText("error.team.terminalReadUnsupported"));
  };
  return {
    terminal: {
      list: scopedQueryHandler({
        local: () => terminals.list(),
        remote: async (serverId) => {
          requireRemoteSupport(serverId);
          const response = await runCauseEffect(
            remoteServers.request(serverId, TEAM_TERMINAL_READ_ROUTES.list, decodeTeamTerminalReadListResponse, {
              method: "POST",
              body: {},
            }),
          );
          return response.terminals;
        },
      }),
      tail: scopedHandler((value) => requireString(value, "agentId"), {
        local: (agentId) => terminals.tail(agentId),
        remote: async (agentId, serverId) => {
          requireRemoteSupport(serverId);
          const response = await runCauseEffect(
            remoteServers.request(serverId, TEAM_TERMINAL_READ_ROUTES.tail, decodeTeamTerminalReadTailResponse, {
              method: "POST",
              body: { agentId },
            }),
          );
          return response.terminal;
        },
      }),
      open: authorizedHandler(fromMainRenderer, decodeOpen, (_event, input) => runCauseEffect(terminals.open(input))),
      write: authorizedHandler(fromMainRenderer, decodeWrite, (_event, input) =>
        terminals.write(input.agentId, input.data),
      ),
      resize: authorizedHandler(fromMainRenderer, decodeResize, (_event, input) =>
        terminals.resize(input.agentId, input),
      ),
    },
  };
}
