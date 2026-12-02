import { type GithubSkillSource, LOCAL_SERVER_ID } from "@openbot/contracts/ipc";
import type { InfraCatalogPort } from "./infra-catalog-port";
import {
  type AgentTeamMember,
  createAgentTeam,
  createTeamAgents,
  type InfraTeamDependencies,
  type InfraTeamResult,
} from "./infra-catalog-team";
import { isLeadAgent, parseAgentMarkdown, type RepoAgentFile } from "./infra-orchestrator-classify";

export const AGENT_IMPORT_LIMIT = 25;
const DEFAULT_AGENT_PICK = 8;

type ImportPort = Pick<InfraCatalogPort, "agent" | "githubRepos">;

export function readRepoSkills(port: ImportPort, fullName: string): Promise<GithubSkillSource> {
  return port.agent.readGithubSkills(`https://github.com/${fullName}`, LOCAL_SERVER_ID);
}

export async function installRepoSkills(
  port: ImportPort,
  agentId: string,
  skillIds: readonly string[],
): Promise<{ installed: number; failed: number }> {
  let installed = 0;
  let failed = 0;
  for (const skillId of skillIds) {
    try {
      await port.agent.installAgentSkill({ agentId, skillId }, LOCAL_SERVER_ID);
      installed += 1;
    } catch {
      failed += 1;
    }
  }
  return { installed, failed };
}

export function defaultAgentPick(files: readonly RepoAgentFile[]): string[] {
  if (files.length <= DEFAULT_AGENT_PICK) return files.map((file) => file.path);
  const leads = files.filter((file) => file.lead).slice(0, AGENT_IMPORT_LIMIT);
  return (leads.length > 0 ? leads : files.slice(0, DEFAULT_AGENT_PICK)).map((file) => file.path);
}

interface AgentImportResult extends InfraTeamResult {
  failed: number;
  limited: boolean;
}

async function loadMembers(
  port: ImportPort,
  fullName: string,
  ref: string,
  files: readonly RepoAgentFile[],
): Promise<{ members: AgentTeamMember[]; failed: number; limited: boolean }> {
  const members: AgentTeamMember[] = [];
  let failed = 0;
  for (const file of files) {
    try {
      const answer = await port.githubRepos.file({ fullName, path: file.path, ref });
      if (answer.outcome === "rate-limited") return { members, failed, limited: true };
      const parsed = parseAgentMarkdown(answer.text);
      const name = parsed.name ?? file.name;
      const purpose = parsed.description ?? name;
      members.push({
        key: name,
        name,
        purpose,
        instructions: parsed.body,
        lead: file.lead || isLeadAgent(`${name} ${purpose}`),
      });
    } catch {
      failed += 1;
    }
  }
  return { members, failed, limited: false };
}

export async function importRepoAgents(
  input: {
    fullName: string;
    ref: string;
    files: readonly RepoAgentFile[];
    asTeam: boolean;
    teamDescription: string;
  },
  dependencies: InfraTeamDependencies & { port: ImportPort },
): Promise<AgentImportResult> {
  const loaded = await loadMembers(dependencies.port, input.fullName, input.ref, input.files);
  const members = input.asTeam
    ? [...loaded.members.filter((member) => member.lead), ...loaded.members.filter((member) => !member.lead)]
    : loaded.members;
  if (members.length === 0)
    return {
      agentIds: [],
      leadAgentId: null,
      channelId: null,
      total: 0,
      failedNames: [],
      instructionsFailed: 0,
      failed: loaded.failed,
      limited: loaded.limited,
    };
  if (input.asTeam && members.length > 1) {
    const team = await createAgentTeam(
      { name: input.fullName.split("/")[1] ?? input.fullName, description: input.teamDescription, members },
      dependencies,
    );
    return { ...team, failed: loaded.failed, limited: loaded.limited };
  }
  const created = await createTeamAgents(members, dependencies.port, dependencies.welcomeSupported);
  return { ...created, channelId: null, failed: loaded.failed, limited: loaded.limited };
}
