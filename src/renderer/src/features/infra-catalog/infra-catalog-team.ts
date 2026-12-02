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

export interface TeamAgentsResult {
  agentIds: string[];
  leadAgentId: string | null;
  total: number;
  failedNames: string[];
  instructionsFailed: number;
}

export interface InfraTeamResult extends TeamAgentsResult {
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

const INSTRUCTION_TRIES = 3;

async function writeInstructions(
  port: Pick<InfraCatalogPort, "agent">,
  agentId: string,
  text: string,
): Promise<boolean> {
  for (let attempt = 0; attempt < INSTRUCTION_TRIES; attempt += 1) {
    try {
      const current = await port.agent.readAgentInstructions(agentId);
      if (current.text.includes(text.trim())) return true;
      const merged = current.text.trim() ? `${current.text.trimEnd()}\n\n${text}` : text;
      await port.agent.saveAgentInstructions({
        agentId,
        text: merged.slice(0, INPUT_LIMITS.agentInstructionsFile),
        expected: current.text,
      });
      return true;
    } catch {}
  }
  return false;
}

function briefingMessage(member: AgentTeamMember, teamName: string, leadName: string | null): string {
  const role = member.purpose.trim() || member.name;
  if (member.lead)
    return [
      `Você é ${member.name}, o coordenador do time "${teamName}". Seu papel: ${role}`,
      "Suas instruções completas estão no seu arquivo de instruções.",
      "Responda em português com uma frase curta: diga que o time está pronto e pergunte o que o usuário quer criar.",
      "Não use ferramentas e não comece nenhum trabalho agora.",
    ].join("\n");
  return [
    `Você é ${member.name} no time "${teamName}". Seu papel: ${role}`,
    leadName ? `O coordenador do time é ${leadName}. Espere as tarefas dele.` : "Espere as tarefas do usuário.",
    "Responda em português com uma frase curta confirmando seu papel. Não use ferramentas e não comece nenhum trabalho agora.",
  ]
    .join("\n")
    .slice(0, INPUT_LIMITS.messageText);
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
  teamName: string | null = null,
): Promise<TeamAgentsResult> {
  const leadName = members.find((member) => member.lead)?.name ?? null;
  const agentIds: string[] = [];
  const failedNames: string[] = [];
  let leadAgentId: string | null = null;
  let instructionsFailed = 0;
  let firstError: unknown = null;
  for (const [index, member] of members.entries()) {
    let agentId: string;
    try {
      const input = newAgentInput(
        {
          name: member.name.slice(0, INPUT_LIMITS.agentName),
          purpose: member.purpose.slice(0, INPUT_LIMITS.agentDescription),
          avatarSeed: avatarSeed(member, index),
          avatarHue: AVATAR_HUES[index % AVATAR_HUES.length] ?? null,
        },
        false,
        welcomeSupported,
      );
      const agent = await port.agent.createAgent(
        teamName === null ? input : { ...input, initialMessage: briefingMessage(member, teamName, leadName) },
      );
      agentId = agent.id;
    } catch (error) {
      firstError ??= error;
      failedNames.push(member.name);
      continue;
    }
    agentIds.push(agentId);
    if (member.lead && leadAgentId === null) leadAgentId = agentId;
    if (
      member.instructions.trim() &&
      !(await writeInstructions(port, agentId, member.instructions.slice(0, INPUT_LIMITS.agentInstructionsFile)))
    )
      instructionsFailed += 1;
  }
  if (agentIds.length === 0 && firstError !== null) throw firstError;
  return { agentIds, leadAgentId, total: members.length, failedNames, instructionsFailed };
}

export async function createAgentTeam(
  team: AgentTeamDraft,
  dependencies: InfraTeamDependencies,
): Promise<InfraTeamResult> {
  const created = await createTeamAgents(team.members, dependencies.port, dependencies.welcomeSupported, team.name);
  const agentIds = created.agentIds;
  const lead = created.leadAgentId ?? agentIds[0] ?? null;
  let channelId: string | null = null;
  if (lead !== null && agentIds.length >= Math.min(2, team.members.length) && dependencies.channels.supported()) {
    const id = crypto.randomUUID();
    const saved = await dependencies.channels
      .command({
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
      })
      .catch(() => false);
    if (saved) channelId = id;
  }
  if (lead !== null)
    await addFolder(dependencies.sidebar, team.name.slice(0, INPUT_LIMITS.sidebarSectionName), lead, agentIds);
  return { ...created, leadAgentId: lead, channelId };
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
