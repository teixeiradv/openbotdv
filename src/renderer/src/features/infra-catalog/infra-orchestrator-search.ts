import type { GitHubRepoSearchSort, GitHubRepoSummary } from "@openbot/contracts/ipc";
import type { AppTextKey } from "@openbot/i18n";

const ORCHESTRATOR_PRESET_IDS = [
  "orquestracao-geral",
  "supervisor-hierarquico",
  "claude-code-orquestracao",
  "claude-code-subagentes",
  "codex-cli-orquestracao",
  "mcp-coordenacao",
  "enxame-agentes",
  "times-de-agentes",
] as const;

export type OrchestratorPresetId = (typeof ORCHESTRATOR_PRESET_IDS)[number];
export type OrchestratorQueryId = OrchestratorPresetId | "custom";

interface OrchestratorPreset {
  id: OrchestratorPresetId;
  labelKey: AppTextKey;
  query: string;
  sort: GitHubRepoSearchSort;
}

const FRESH = "pushed:>2025-06-01 archived:false fork:false";

export const ORCHESTRATOR_PRESETS: readonly OrchestratorPreset[] = [
  {
    id: "orquestracao-geral",
    labelKey: "infraCatalog.orchestrators.preset.general",
    query: `multi-agent orchestration in:name,description stars:>100 ${FRESH}`,
    sort: "stars",
  },
  {
    id: "supervisor-hierarquico",
    labelKey: "infraCatalog.orchestrators.preset.supervisor",
    query: `"supervisor agent" OR "hierarchical multi-agent" OR "hierarchical agents" in:name,description stars:>20 ${FRESH}`,
    sort: "stars",
  },
  {
    id: "claude-code-orquestracao",
    labelKey: "infraCatalog.orchestrators.preset.claudeCode",
    query: `topic:claude-code orchestration in:name,description,topics stars:>50 ${FRESH}`,
    sort: "stars",
  },
  {
    id: "claude-code-subagentes",
    labelKey: "infraCatalog.orchestrators.preset.subagents",
    query: `claude code subagents orchestration in:name,description stars:>30 ${FRESH}`,
    sort: "stars",
  },
  {
    id: "codex-cli-orquestracao",
    labelKey: "infraCatalog.orchestrators.preset.codex",
    query: `codex orchestrator in:name,description stars:>30 ${FRESH}`,
    sort: "stars",
  },
  {
    id: "mcp-coordenacao",
    labelKey: "infraCatalog.orchestrators.preset.mcp",
    query: `mcp agents coordination in:name,description stars:>10 ${FRESH}`,
    sort: "stars",
  },
  {
    id: "enxame-agentes",
    labelKey: "infraCatalog.orchestrators.preset.swarm",
    query: `swarm multi-agent in:name,description,topics stars:>100 ${FRESH}`,
    sort: "stars",
  },
  {
    id: "times-de-agentes",
    labelKey: "infraCatalog.orchestrators.preset.teams",
    query: `"agent teams" in:name,description stars:>30 ${FRESH}`,
    sort: "stars",
  },
];

export const ORCHESTRATOR_SEARCH_LIMIT = 30;

const STRONG_TERMS = [
  "orchestrator",
  "orchestration",
  "orchestrate",
  "multi-agent",
  "multiagent",
  "multi agent",
  "subagent",
  "sub-agent",
  "subagents",
  "supervisor",
  "hierarchical",
  "swarm",
  "agent team",
  "agent teams",
  "crew",
  "lead agent",
  "manager agent",
  "worker agents",
  "delegate",
  "delegation",
  "coordinate agents",
  "coordination",
  "fleet of agents",
  "agent fleet",
] as const;

const MEDIUM_TERMS = [
  "agents",
  "agent",
  "claude code",
  "claude-code",
  "codex",
  "gemini cli",
  "opencode",
  "mcp",
  "a2a",
  "langgraph",
  "autogen",
  "crewai",
  "tmux",
  "parallel",
  "workflow",
  "harness",
  "skills",
  "plugin",
] as const;

const NEGATIVE_TERMS = [
  "reinforcement learning",
  "marl",
  "benchmark",
  "dataset",
  "paper",
  "survey",
  "secrets manager",
  "quant",
  "trading",
  "propaganda",
  "memory engine",
  "rag",
] as const;

const BOOSTED_TOPICS: ReadonlySet<string> = new Set([
  "multi-agent",
  "multi-agent-systems",
  "agent-orchestration",
  "orchestration",
  "subagents",
  "claude-code",
  "agent-teams",
  "swarm",
  "hierarchical-agents",
  "crewai",
  "langgraph",
  "mcp",
]);

const WEIGHT = { strong: 3, medium: 1, negative: -4, topic: 2 } as const;
const ORCHESTRATOR_THRESHOLDS = { show: 4, highlight: 8, minStars: 20 } as const;
const DAY_MS = 24 * 60 * 60 * 1000;
const STALE_DAYS = 180;
const LIST_PATTERN = /\bawesome\b|curated list|collection of|compilation of|index of|tutorials/iu;
const WARNED_LICENSES: ReadonlySet<string> = new Set(["NOASSERTION", "Other", "AGPL-3.0"]);

interface OrchestratorScore {
  score: number;
  strongTerms: string[];
  list: boolean;
}

export interface ScoredOrchestratorRepo extends OrchestratorScore {
  repo: GitHubRepoSummary;
  highlight: boolean;
  stale: boolean;
  licenseWarning: boolean;
  queries: OrchestratorQueryId[];
}

export interface OrchestratorBatch {
  queryId: OrchestratorQueryId;
  repositories: readonly GitHubRepoSummary[];
}

interface OrchestratorResults {
  repos: ScoredOrchestratorRepo[];
  lists: ScoredOrchestratorRepo[];
}

function escapeTerm(term: string): string {
  return term.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function hasTerm(text: string, term: string): boolean {
  return new RegExp(`(^|[^a-z0-9])${escapeTerm(term)}($|[^a-z0-9])`, "u").test(text);
}

function repoName(repo: GitHubRepoSummary): string {
  return repo.fullName.split("/")[1] ?? repo.fullName;
}

function pushAgeDays(repo: GitHubRepoSummary, now: number): number | null {
  if (!repo.pushedAt) return null;
  const time = Date.parse(repo.pushedAt);
  return Number.isNaN(time) ? null : (now - time) / DAY_MS;
}

function recencyBonus(age: number | null) {
  if (age === null) return 0;
  if (age <= 90) return 2;
  return age <= STALE_DAYS ? 1 : 0;
}

function scoreOrchestratorRepo(repo: GitHubRepoSummary, now: number): OrchestratorScore {
  const text = [repoName(repo), repo.description ?? "", repo.topics.join(" ")].join(" ").toLowerCase();
  const strongTerms = STRONG_TERMS.filter((term) => hasTerm(text, term));
  const medium = MEDIUM_TERMS.filter((term) => hasTerm(text, term)).length;
  const negative = NEGATIVE_TERMS.filter((term) => hasTerm(text, term)).length;
  const topics = repo.topics.filter((topic) => BOOSTED_TOPICS.has(topic.toLowerCase())).length;
  const score =
    strongTerms.length * WEIGHT.strong +
    medium * WEIGHT.medium +
    negative * WEIGHT.negative +
    topics * WEIGHT.topic +
    Math.log10(Math.max(1, repo.stars)) +
    recencyBonus(pushAgeDays(repo, now));
  const list = LIST_PATTERN.test(repoName(repo)) || LIST_PATTERN.test(repo.description ?? "");
  return { score: Math.round(score * 10) / 10, strongTerms: [...strongTerms], list };
}

function licenseWarning(license: string | null): boolean {
  return license === null || WARNED_LICENSES.has(license) || license.startsWith("AGPL");
}

function relevant(entry: ScoredOrchestratorRepo): boolean {
  if (entry.repo.archived || entry.repo.stars < ORCHESTRATOR_THRESHOLDS.minStars) return false;
  if (entry.strongTerms.length === 0) return false;
  return entry.list || entry.score >= ORCHESTRATOR_THRESHOLDS.show;
}

export function mergeOrchestratorResults(batches: readonly OrchestratorBatch[], now: number): OrchestratorResults {
  const merged = new Map<string, ScoredOrchestratorRepo>();
  for (const batch of batches) {
    for (const repo of batch.repositories) {
      const key = repo.fullName.toLowerCase();
      const known = merged.get(key);
      if (known) {
        if (!known.queries.includes(batch.queryId)) known.queries.push(batch.queryId);
        continue;
      }
      const scored = scoreOrchestratorRepo(repo, now);
      const age = pushAgeDays(repo, now);
      merged.set(key, {
        ...scored,
        repo,
        highlight: scored.score >= ORCHESTRATOR_THRESHOLDS.highlight,
        stale: age !== null && age > STALE_DAYS,
        licenseWarning: licenseWarning(repo.license),
        queries: [batch.queryId],
      });
    }
  }
  const shown = [...merged.values()].filter(relevant).sort((a, b) => b.score - a.score || b.repo.stars - a.repo.stars);
  return { repos: shown.filter((entry) => !entry.list), lists: shown.filter((entry) => entry.list) };
}

export function customOrchestratorQuery(text: string): string | null {
  const query = text.trim();
  if (!query) return null;
  const filters = [/\barchived:/u.test(query) ? null : "archived:false", /\bfork:/u.test(query) ? null : "fork:false"]
    .filter((filter) => filter !== null)
    .join(" ");
  return filters ? `${query} ${filters}` : query;
}
