import { type QueueSnapshot, queueHoldWorker } from "@openbot/contracts/ipc";
import type { AgentProfile } from "@openbot/ui/data";

export type AgentHotelAgent = Pick<
  AgentProfile,
  "id" | "name" | "title" | "avatarSeed" | "avatarHue" | "avatarUrl" | "avatarColor"
>;

export const AGENT_HOTEL_SECTORS = [
  "directoria",
  "technology",
  "quality",
  "design",
  "marketing",
  "sales",
  "support",
  "data",
  "finance",
  "unclassified",
] as const;

export type AgentHotelSector = (typeof AGENT_HOTEL_SECTORS)[number];

export type AgentHotelStatus = "unavailable" | "error" | "queued" | "working" | "stopped";
export interface AgentHotelRuntimeWork {
  starting: boolean;
  running: boolean;
  failed: boolean;
}

export interface AgentsHotelInput {
  agents: readonly AgentHotelAgent[];
  rosterReady: boolean;
  runtimeReady: boolean;
  queueSnapshotReadyByAgent: Record<string, boolean>;
  activeTurns: Record<string, string | null>;
  queues: Record<string, QueueSnapshot>;
  runtimeWork: Record<string, AgentHotelRuntimeWork | undefined>;
}

export interface AgentHotelRow {
  agent: AgentHotelAgent;
  sector: AgentHotelSector;
  status: AgentHotelStatus;
  producing: boolean;
  queuedCount: number;
}

export interface AgentsHotelSnapshot {
  available: boolean;
  counts: { producing: number | null; queued: number | null; stopped: number | null; errors: number | null };
  agents: AgentHotelRow[];
}

export function buildAgentsHotelSnapshot(input: AgentsHotelInput): AgentsHotelSnapshot {
  if (!input.rosterReady || !input.runtimeReady) {
    return {
      available: false,
      counts: { producing: null, queued: null, stopped: null, errors: null },
      agents: input.agents.map((agent) => ({
        agent,
        sector: sectorOfAgent(agent),
        status: "unavailable",
        producing: false,
        queuedCount: 0,
      })),
    };
  }

  const queuesAvailable = input.agents.every((agent) => input.queueSnapshotReadyByAgent[agent.id] === true);
  let producing = 0;
  let queued = 0;
  let stopped = 0;
  let errors = 0;
  const rows = input.agents.map((agent): AgentHotelRow => {
    if (input.queueSnapshotReadyByAgent[agent.id] !== true) {
      return {
        agent,
        sector: sectorOfAgent(agent),
        status: "unavailable",
        producing: false,
        queuedCount: 0,
      };
    }
    const queue = input.queues[agent.id];
    const work = input.runtimeWork[agent.id];
    const deliveries = queue?.deliveries ?? [];
    const queuedCount = deliveries.reduce((count, delivery) => count + Number(delivery.status === "queued"), 0);
    const active =
      Boolean(input.activeTurns[agent.id]) ||
      Boolean(work?.starting || work?.running) ||
      queueHoldWorker(queue?.hold) === agent.id ||
      deliveries.some((delivery) => delivery.status === "starting" || delivery.status === "running");
    const failed = work?.failed === true;
    const status: AgentHotelStatus = failed ? "error" : queuedCount > 0 ? "queued" : active ? "working" : "stopped";

    if (active && !failed) producing += 1;
    if (queuedCount > 0) queued += 1;
    if (status === "stopped") stopped += 1;
    if (failed) errors += 1;

    return {
      agent,
      sector: sectorOfAgent(agent),
      status,
      producing: active && !failed,
      queuedCount,
    };
  });

  return {
    available: queuesAvailable,
    counts: queuesAvailable
      ? { producing, queued, stopped, errors }
      : { producing: null, queued: null, stopped: null, errors: null },
    agents: rows,
  };
}

// Perfis da operação costumam ter título vazio; o nome (ex.: "Desenvolvedor Backend") é a fonte nesse caso.
function sectorOfAgent(agent: Pick<AgentHotelAgent, "name" | "title">): AgentHotelSector {
  return inferAgentHotelSector(agent.title.trim() ? agent.title : agent.name);
}

export function inferAgentHotelSector(title: string): AgentHotelSector {
  const normalized = normalize(title).replace(/\s+/g, " ").trim();
  const exactTitles: Readonly<Record<string, AgentHotelSector>> = {
    "diretor de tecnologia": "technology",
    "diretora de tecnologia": "technology",
    "director of technology": "technology",
    "arquiteto de software": "technology",
    "desenvolvedor frontend": "technology",
    "desenvolvedor backend": "technology",
    "desenvolvedor mobile": "technology",
    "engenheiro de devops": "technology",
    "diretor de qualidade": "quality",
    "diretora de qualidade": "quality",
    "corretor de prs": "quality",
    "analista de testes": "quality",
    "analista de seguranca": "quality",
    "auditor de sistemas web": "quality",
    "diretor de design": "design",
    "designer de produto": "design",
    "diretor de marketing": "marketing",
    "produtor de conteudo": "marketing",
    "analista de conteudo": "marketing",
    "redator de copy": "marketing",
    "diretor de vendas": "sales",
    "estrategista de ofertas": "sales",
    "diretor de atendimento": "support",
    "analista de atendimento": "support",
    "diretor de dados": "data",
    "pesquisador de tendencias de mercado": "data",
    "monitor de novidades de ia": "data",
    "analista de diagnosticos": "data",
    "diretor financeiro": "finance",
    "analista financeiro": "finance",
    mestre: "directoria",
    "chefe de gabinete": "directoria",
    "estrategista chefe": "directoria",
    "chief of staff": "directoria",
  };
  const matched = exactTitles[normalized];
  if (matched) return matched;
  if (
    /^(diretor|diretora|director|directora) (de|of) (tecnologia|technology|qualidade|quality|design|marketing|vendas|sales|atendimento|support|dados|data|financas|finance)$/.test(
      normalized,
    )
  ) {
    const department = normalized.split(" ").at(-1);
    const sector: Readonly<Record<string, AgentHotelSector>> = {
      tecnologia: "technology",
      technology: "technology",
      qualidade: "quality",
      quality: "quality",
      design: "design",
      marketing: "marketing",
      vendas: "sales",
      sales: "sales",
      atendimento: "support",
      support: "support",
      dados: "data",
      data: "data",
      financas: "finance",
      finance: "finance",
    };
    return department ? (sector[department] ?? "unclassified") : "unclassified";
  }
  return "unclassified";
}

export function groupAgentHotelRows(rows: readonly AgentHotelRow[]) {
  return AGENT_HOTEL_SECTORS.map((sector) => ({
    sector,
    rows: rows
      .filter((row) => row.sector === sector)
      .slice()
      .sort(
        (a, b) =>
          seniority(a.agent.name, a.agent.title) - seniority(b.agent.name, b.agent.title) ||
          a.agent.name.localeCompare(b.agent.name),
      ),
  }));
}

function seniority(name: string, title: string): 0 | 1 | 2 {
  const normalizedName = normalize(name);
  const normalizedTitle = normalize(title);
  if (
    normalizedName === "mestre" ||
    normalizedName === "chefe de gabinete" ||
    normalizedName === "estrategista chefe" ||
    normalizedTitle === "mestre" ||
    normalizedTitle === "chefe de gabinete" ||
    normalizedTitle === "estrategista chefe" ||
    normalizedTitle === "chief of staff"
  ) {
    return 0;
  }
  return isDirector(title) ? 1 : 2;
}

function isDirector(title: string): boolean {
  const normalizedTitle = normalize(title).trim();
  return /^(diretor|diretora|director|directora) (de|of) .+$/.test(normalizedTitle);
}

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase()
    .replace(/[-_]+/g, " ");
}
