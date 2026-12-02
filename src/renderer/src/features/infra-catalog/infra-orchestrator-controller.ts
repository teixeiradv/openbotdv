import type { GitHubRepoSearchSort } from "@openbot/contracts/ipc";
import { createStore } from "solid-js";
import type { InfraCatalogPort } from "./infra-catalog-port";
import { classifyRepoTree, type RepoClassification } from "./infra-orchestrator-classify";
import {
  customOrchestratorQuery,
  mergeOrchestratorResults,
  ORCHESTRATOR_PRESETS,
  ORCHESTRATOR_SEARCH_LIMIT,
  type OrchestratorBatch,
  type OrchestratorPresetId,
  type OrchestratorQueryId,
  type ScoredOrchestratorRepo,
} from "./infra-orchestrator-search";

export type RepoAnalysis =
  | { phase: "loading" }
  | { phase: "found"; ref: string; classification: RepoClassification }
  | { phase: "limited"; resetAt: string | null }
  | { phase: "failed"; error: string };

interface OrchestratorSearchState {
  presets: OrchestratorPresetId[];
  extra: string;
  phase: "idle" | "searching" | "done";
  done: number;
  total: number;
  repos: ScoredOrchestratorRepo[];
  lists: ScoredOrchestratorRepo[];
  limitedAt: string | null;
  limited: boolean;
  unauthenticated: boolean;
  failed: number;
  analyses: Record<string, RepoAnalysis>;
}

type SearchPort = Pick<InfraCatalogPort, "githubRepos">;

interface PlannedQuery {
  id: OrchestratorQueryId;
  query: string;
  sort: GitHubRepoSearchSort;
}

export function createOrchestratorController(port: () => SearchPort) {
  const [state, setState] = createStore<OrchestratorSearchState>({
    presets: ORCHESTRATOR_PRESETS.map((preset) => preset.id),
    extra: "",
    phase: "idle",
    done: 0,
    total: 0,
    repos: [],
    lists: [],
    limitedAt: null,
    limited: false,
    unauthenticated: false,
    failed: 0,
    analyses: {},
  });

  function togglePreset(id: OrchestratorPresetId) {
    setState((draft) => {
      draft.presets = draft.presets.includes(id)
        ? draft.presets.filter((current) => current !== id)
        : ORCHESTRATOR_PRESETS.map((preset) => preset.id).filter(
            (candidate) => candidate === id || draft.presets.includes(candidate),
          );
    });
  }

  function queries(): PlannedQuery[] {
    const list: PlannedQuery[] = ORCHESTRATOR_PRESETS.filter((preset) => state.presets.includes(preset.id)).map(
      (preset) => ({ id: preset.id, query: preset.query, sort: preset.sort }),
    );
    const custom = customOrchestratorQuery(state.extra);
    if (custom) list.push({ id: "custom", query: custom, sort: "best-match" });
    return list;
  }

  async function search() {
    if (state.phase === "searching") return;
    const planned = queries();
    if (planned.length === 0) return;
    setState((draft) => {
      draft.phase = "searching";
      draft.done = 0;
      draft.total = planned.length;
      draft.limited = false;
      draft.limitedAt = null;
      draft.unauthenticated = false;
      draft.failed = 0;
    });
    const batches: OrchestratorBatch[] = [];
    for (const entry of planned) {
      try {
        const result = await port().githubRepos.search({
          query: entry.query,
          sort: entry.sort,
          limit: ORCHESTRATOR_SEARCH_LIMIT,
        });
        if (result.outcome === "rate-limited") {
          setState((draft) => {
            draft.limited = true;
            draft.limitedAt = result.resetAt;
            draft.unauthenticated = !result.authenticated;
          });
          break;
        }
        batches.push({ queryId: entry.id, repositories: result.repositories });
        setState((draft) => {
          if (!result.authenticated) draft.unauthenticated = true;
        });
      } catch {
        setState((draft) => {
          draft.failed += 1;
        });
      }
      const merged = mergeOrchestratorResults(batches, Date.now());
      setState((draft) => {
        draft.done += 1;
        draft.repos = merged.repos;
        draft.lists = merged.lists;
      });
    }
    setState((draft) => {
      draft.phase = "done";
    });
  }

  function setAnalysis(fullName: string, analysis: RepoAnalysis) {
    setState((draft) => {
      draft.analyses[fullName] = analysis;
    });
  }

  async function analyze(entry: ScoredOrchestratorRepo, errorText: (error: unknown) => string) {
    const fullName = entry.repo.fullName;
    if (state.analyses[fullName]?.phase === "loading") return;
    setAnalysis(fullName, { phase: "loading" });
    try {
      const tree = await port().githubRepos.tree({ fullName, ref: entry.repo.defaultBranch });
      if (tree.outcome === "rate-limited") setAnalysis(fullName, { phase: "limited", resetAt: tree.resetAt });
      else
        setAnalysis(fullName, {
          phase: "found",
          ref: tree.ref,
          classification: classifyRepoTree(tree.entries, tree.truncated),
        });
    } catch (error) {
      setAnalysis(fullName, { phase: "failed", error: errorText(error) });
    }
  }

  return {
    state,
    togglePreset,
    setExtra: (extra: string) =>
      setState((draft) => {
        draft.extra = extra;
      }),
    search,
    analyze,
  };
}
