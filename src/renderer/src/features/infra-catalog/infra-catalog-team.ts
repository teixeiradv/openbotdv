import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import {
  AVATAR_HUES,
  type ChannelCommand,
  type InfraCatalogTeamRole,
  type InfraCatalogType,
  type SidebarLayoutAction,
  type SidebarLayoutSnapshot,
} from "@openbot/contracts/ipc";
import { newAgentInput } from "../agents/agent-create-input";
import type { InfraCatalogPort } from "./infra-catalog-port";

export interface InfraTeamDependencies {
  port: Pick<InfraCatalogPort, "agent">;
  welcomeSupported: boolean;
  channels: { supported: () => boolean; command: (input: ChannelCommand) => Promise<boolean> };
  sidebar: {
    supported: boolean;
    layout: () => SidebarLayoutSnapshot;
    apply: (action: SidebarLayoutAction) => Promise<SidebarLayoutSnapshot>;
  };
}

export interface InfraTeamResult {
  agentIds: string[];
  leadAgentId: string | null;
  channelId: string | null;
}

export interface AgentTeamMember {
  key: string;
  name: string;
  purpose: string;
  instructions: string;
  lead: boolean;
}

interface AgentTeamDraft {
  name: string;
  description: string;
  members: readonly AgentTeamMember[];
}

function avatarSeed(member: AgentTeamMember, index: number): string {
  const base = member.key
    .toLowerCase()
    .replace(/[^a-z0-9-]+/gu, "-")
    .slice(0, 80);
  return `infra-${base || "role"}-${index}-${crypto.randomUUID().slice(0, 8)}`;
}

function roleInstructions(type: InfraCatalogType, role: InfraCatalogTeamRole): string {
  const lead = type.team.find((member) => member.lead);
  const members = type.team.map((member) => `- ${member.name}${member.lead ? " (coordenador)" : ""}`).join("\n");
  return [
    `# ${role.name}`,
    role.instructions,
    `## Time: ${type.name}`,
    type.description,
    lead && lead.id !== role.id ? `Coordenador do time: ${lead.name}.` : null,
    `Membros:\n${members}`,
    `## Stacks do catálogo\n${type.stacks.map((stack) => `- ${stack.name}: ${stack.whenToUse}`).join("\n")}`,
    `## Hospedagem\n${type.hosting.map((host) => `- ${host}`).join("\n")}`,
  ]
    .filter((part) => part !== null)
    .join("\n\n")
    .slice(0, INPUT_LIMITS.agentInstructionsFile);
}

async function writeInstructions(port: Pick<InfraCatalogPort, "agent">, agentId: string, text: string): Promise<void> {
  try {
    const current = await port.agent.readAgentInstructions(agentId);
    const merged = current.text.trim() ? `${current.text.trimEnd()}\n\n${text}` : text;
    await port.agent.saveAgentInstructions({
      agentId,
      text: merged.slice(0, INPUT_LIMITS.agentInstructionsFile),
      expected: current.text,
    });
  } catch {
    return;
  }
}

async function addFolder(
  sidebar: InfraTeamDependencies["sidebar"],
  name: string,
  leadAgentId: string,
  agentIds: readonly string[],
): Promise<void> {
  if (!sidebar.supported) return;
  try {
    const known = new Set(sidebar.layout().sections.map((section) => section.id));
    const created = await sidebar.apply({ type: "create", name, agentId: leadAgentId });
    const section = created.sections.find((candidate) => !known.has(candidate.id));
    if (!section) return;
    for (const agentId of agentIds) {
      if (agentId !== leadAgentId) await sidebar.apply({ type: "assign", agentId, sectionId: section.id });
    }
  } catch {
    return;
  }
}

export async function createTeamAgents(
  members: readonly AgentTeamMember[],
  port: Pick<InfraCatalogPort, "agent">,
  welcomeSupported: boolean,
): Promise<{ agentIds: string[]; leadAgentId: string | null }> {
  const agentIds: string[] = [];
  let leadAgentId: string | null = null;
  for (const [index, member] of members.entries()) {
    const agent = await port.agent.createAgent(
      newAgentInput(
        {
          name: member.name.slice(0, INPUT_LIMITS.agentName),
          purpose: member.purpose.slice(0, INPUT_LIMITS.agentDescription),
          avatarSeed: avatarSeed(member, index),
          avatarHue: AVATAR_HUES[index % AVATAR_HUES.length] ?? null,
        },
        false,
        welcomeSupported,
      ),
    );
    agentIds.push(agent.id);
    if (member.lead && leadAgentId === null) leadAgentId = agent.id;
    if (member.instructions.trim())
      await writeInstructions(port, agent.id, member.instructions.slice(0, INPUT_LIMITS.agentInstructionsFile));
  }
  return { agentIds, leadAgentId };
}

export async function createAgentTeam(
  team: AgentTeamDraft,
  dependencies: InfraTeamDependencies,
): Promise<InfraTeamResult> {
  const { agentIds, leadAgentId } = await createTeamAgents(
    team.members,
    dependencies.port,
    dependencies.welcomeSupported,
  );
  const lead = leadAgentId ?? agentIds[0] ?? null;
  let channelId: string | null = null;
  if (lead !== null && dependencies.channels.supported()) {
    const id = crypto.randomUUID();
    const saved = await dependencies.channels.command({
      type: "save",
      operationId: crypto.randomUUID(),
      channelId: id,
      draft: {
        name: team.name.slice(0, INPUT_LIMITS.agentName),
        title: "",
        instructions: team.description.slice(0, INPUT_LIMITS.agentDescription),
        members: agentIds.map((agentId) => ({ agentId })),
        leadAgentId: lead,
      },
    });
    if (saved) channelId = id;
  }
  if (lead !== null)
    await addFolder(dependencies.sidebar, team.name.slice(0, INPUT_LIMITS.sidebarSectionName), lead, agentIds);
  return { agentIds, leadAgentId: lead, channelId };
}

export function createInfraTeam(type: InfraCatalogType, dependencies: InfraTeamDependencies): Promise<InfraTeamResult> {
  return createAgentTeam(
    {
      name: type.name,
      description: type.description,
      members: type.team.map((role) => ({
        key: role.id,
        name: role.name,
        purpose: role.instructions,
        instructions: roleInstructions(type, role),
        lead: role.lead,
      })),
    },
    dependencies,
  );
}
