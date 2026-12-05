import type { AgentDefaults } from "@openbot/contracts/ipc";
import type { IphoneInstructionQueueResult } from "@openbot/contracts/iphone-instruction-v1";
import type { IphoneInstructionBridge } from "../iphone-instruction-bridge";
import { queueIphoneInstructionForAgent } from "../iphone-instruction-queue";
import { type IpcGroupHandlers, payloadHandler } from "./define-ipc-group";
import { parseEnqueueIphoneInstructionInput } from "./iphone-instruction-inputs";

export interface IphoneInstructionIpcDependencies {
  instructions: Pick<IphoneInstructionBridge, "enqueue">;
  agentDefaults: () => AgentDefaults;
  findAgent: (agentId: string) => { allowAutomation?: boolean | null | undefined } | null;
}

export function iphoneInstructionIpcHandlers({
  instructions,
  agentDefaults,
  findAgent,
}: IphoneInstructionIpcDependencies): Pick<IpcGroupHandlers, "iphoneInstructions"> {
  return {
    iphoneInstructions: {
      enqueue: payloadHandler(
        parseEnqueueIphoneInstructionInput,
        (input): IphoneInstructionQueueResult =>
          queueIphoneInstructionForAgent(input, {
            enqueue: (instruction) => instructions.enqueue(instruction),
            agentDefaults: agentDefaults(),
            findAgent: (agentId) => {
              const agent = findAgent(agentId);
              return agent === null ? null : { allowAutomation: agent.allowAutomation ?? undefined };
            },
          }),
      ),
    },
  };
}
