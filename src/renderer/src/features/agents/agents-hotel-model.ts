import type { AvatarHue } from "@openbot/contracts/ipc";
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
export type AgentHotelAvatarShape = "poulpe" | "fantome" | "meduse" | "hexagone" | "cercle";
export type AgentHotelAvatarExpression = "fier" | "heureux";

export interface AgentHotelAvatarPresentation {
  shape: AgentHotelAvatarShape;
  expression: AgentHotelAvatarExpression;
}

export interface AgentHotelRuntimeWork {
  starting: boolean;
  running: boolean;
  failed: boolean;
}

export interface AgentsHotelInput {
  agents: readonly AgentHotelAgent[];
  rosterReady: boolean;
  runtimeReady: boolean;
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
  const available = input.rosterReady && input.runtimeReady;
  if (!available) {
    return {
      available: false,
      counts: { producing: null, queued: null, stopped: null, errors: null },
      agents: input.agents.map((agent) => ({
        agent,
        sector: inferAgentHotelSector(`${agent.title} ${agent.name}`),
        status: "unavailable",
        producing: false,
        queuedCount: 0,
      })),
    };
  }

  let producing = 0;
  let queued = 0;
  let stopped = 0;
  let errors = 0;
  const rows = input.agents.map((agent): AgentHotelRow => {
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
      sector: inferAgentHotelSector(`${agent.title} ${agent.name}`),
      status,
      producing: active && !failed,
      queuedCount,
    };
  });

  return {
    available: true,
    counts: { producing, queued, stopped, errors },
    agents: rows,
  };
}

export function inferAgentHotelSector(title: string): AgentHotelSector {
  const normalized = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase();
  const rules: readonly [Exclude<AgentHotelSector, "unclassified">, RegExp][] = [
    [
      "technology",
      /\b(tecnologia|technology|frontend|backend|mobile|devops|developer|desenvolvedor|software|programador|programming|engenheiro)\b/,
    ],
    ["quality", /\b(qualidade|quality|qa|test|tester|testing|auditor)\b/],
    ["design", /\b(design|designer|ux|ui)\b/],
    ["marketing", /\b(marketing|conteudo|content|growth|seo|social media)\b/],
    ["sales", /\b(vendas|sales|comercial|revenue|closer)\b/],
    ["support", /\b(suporte|support|atendimento|customer|service|success|cs)\b/],
    ["data", /\b(dados|data|analytics|analista|analyst)\b/],
    ["finance", /\b(financas|finance|financeiro|accounting|contabil)\b/],
    [
      "directoria",
      /\b(diretoria|diretor|diretora|director|directora|ceo|cto|coo|cfo|presidente|mestre|chefe|chief|head)\b/,
    ],
  ];
  return rules.find(([, pattern]) => pattern.test(normalized))?.[0] ?? "unclassified";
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

export function agentHotelAvatarPresentation(name: string, title: string): AgentHotelAvatarPresentation {
  const normalizedName = normalize(name);
  const normalizedTitle = normalize(title);
  if (normalizedName === "mestre" || /\bmestre\b/.test(normalizedTitle)) return { shape: "poulpe", expression: "fier" };
  if (normalizedName === "chefe" || /\bchefe de gabinete\b|\bchief of staff\b/.test(normalizedTitle)) {
    return { shape: "fantome", expression: "fier" };
  }
  if (/\bestrategista chefe\b|\bchief strategist\b/.test(`${normalizedName} ${normalizedTitle}`)) {
    return { shape: "meduse", expression: "fier" };
  }
  if (isDirector(name, title)) return { shape: "hexagone", expression: "fier" };
  return { shape: "cercle", expression: "heureux" };
}

export function agentHotelSectorHue(sector: AgentHotelSector): AvatarHue | undefined {
  const hues: Partial<Record<AgentHotelSector, AvatarHue>> = {
    directoria: 0,
    technology: 280,
    quality: 215,
    design: 55,
    marketing: 320,
    sales: 150,
    support: 185,
    data: 245,
    finance: 30,
  };
  return hues[sector];
}

function seniority(name: string, title: string): 0 | 1 | 2 {
  const normalizedName = normalize(name);
  const normalizedTitle = normalize(title);
  if (
    normalizedName === "mestre" ||
    normalizedName === "chefe" ||
    /\b(ceo|cto|coo|cfo|mestre|chief of staff|chefe de gabinete|estrategista chefe)\b/.test(
      `${normalizedName} ${normalizedTitle}`,
    )
  ) {
    return 0;
  }
  return isDirector(name, title) ? 1 : 2;
}

function isDirector(name: string, title: string): boolean {
  return /\b(diretor|diretora|director|directora|ceo|cto|coo|cfo|presidente|vp|vice president|head)\b/.test(
    normalize(`${name} ${title}`),
  );
}

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase()
    .replace(/[-_]+/g, " ");
}
