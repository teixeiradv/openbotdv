import type { GitHubRepoSearchSort } from "@openbot/contracts/ipc";
import type { AppTextKey } from "@openbot/i18n";

export interface OrchestratorPreset {
  id: string;
  labelKey: AppTextKey;
  query: string;
  sort: GitHubRepoSearchSort;
}

export const ORCHESTRATOR_PRESETS: readonly OrchestratorPreset[] = [
  {
    id: "orchestration",
    labelKey: "infraCatalog.orchestrators.preset.general",
    query: "topic:agent-orchestration stars:>20",
    sort: "stars",
  },
  {
    id: "multi-agent",
    labelKey: "infraCatalog.orchestrators.preset.multiAgent",
    query: "topic:multi-agent-systems stars:>50",
    sort: "stars",
  },
  {
    id: "supervisor",
    labelKey: "infraCatalog.orchestrators.preset.supervisor",
    query: "supervisor agents multi-agent in:name,description stars:>20",
    sort: "stars",
  },
  {
    id: "subagents",
    labelKey: "infraCatalog.orchestrators.preset.subagents",
    query: "claude code subagents in:name,description,topics stars:>20",
    sort: "stars",
  },
  {
    id: "teams",
    labelKey: "infraCatalog.orchestrators.preset.teams",
    query: "agent team orchestrator in:name,description stars:>20",
    sort: "stars",
  },
  {
    id: "crewai",
    labelKey: "infraCatalog.orchestrators.preset.crewai",
    query: "topic:crewai stars:>20",
    sort: "stars",
  },
  {
    id: "autogen",
    labelKey: "infraCatalog.orchestrators.preset.autogen",
    query: "topic:autogen stars:>20",
    sort: "stars",
  },
  {
    id: "langgraph",
    labelKey: "infraCatalog.orchestrators.preset.langgraph",
    query: "topic:langgraph multi-agent stars:>20",
    sort: "stars",
  },
  {
    id: "swarm",
    labelKey: "infraCatalog.orchestrators.preset.swarm",
    query: "swarm multi-agent in:name,description,topics stars:>50",
    sort: "stars",
  },
  {
    id: "mcp",
    labelKey: "infraCatalog.orchestrators.preset.mcp",
    query: "mcp multi-agent orchestration in:name,description stars:>10",
    sort: "stars",
  },
];
