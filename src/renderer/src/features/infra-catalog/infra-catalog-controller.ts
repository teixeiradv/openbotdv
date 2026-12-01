import type { GitHubRepoSummary, InfraCatalog, InfraCatalogType } from "@openbot/contracts/ipc";
import { createMemo, createStore } from "solid-js";
import type { InfraCatalogPort } from "./infra-catalog-port";

export type LiveRepos =
  | { phase: "idle" }
  | { phase: "loading" }
  | { phase: "found"; repos: GitHubRepoSummary[]; cached: boolean }
  | { phase: "limited"; resetAt: string | null }
  | { phase: "failed"; error: string };

const LIVE_RESULTS = 20;

function liveOnly(type: InfraCatalogType, repos: readonly GitHubRepoSummary[]): GitHubRepoSummary[] {
  const curated = new Set(type.repos.map((repo) => repo.fullName.toLowerCase()));
  return repos.filter((repo) => !repo.archived && !curated.has(repo.fullName.toLowerCase()));
}

export function createInfraCatalogController(port: () => InfraCatalogPort) {
  const [state, setState] = createStore<{
    phase: "loading" | "ready" | "failed";
    catalog: InfraCatalog | null;
    selectedId: string | null;
    live: Record<string, LiveRepos>;
  }>({ phase: "loading", catalog: null, selectedId: null, live: {} });

  async function load() {
    setState((draft) => {
      draft.phase = "loading";
    });
    try {
      const catalog = await port().infraCatalog.list();
      setState((draft) => {
        draft.catalog = catalog;
        draft.phase = "ready";
      });
    } catch {
      setState((draft) => {
        draft.phase = "failed";
      });
    }
  }

  const selected = createMemo(() => state.catalog?.types.find((type) => type.id === state.selectedId) ?? null);

  function setLive(typeId: string, live: LiveRepos) {
    setState((draft) => {
      draft.live[typeId] = live;
    });
  }

  async function refreshLive(type: InfraCatalogType, errorText: (error: unknown) => string) {
    if (state.live[type.id]?.phase === "loading") return;
    setLive(type.id, { phase: "loading" });
    try {
      const result = await port().githubRepos.search({ query: type.searchQuery, sort: "stars", limit: LIVE_RESULTS });
      if (result.outcome === "rate-limited") setLive(type.id, { phase: "limited", resetAt: result.resetAt });
      else setLive(type.id, { phase: "found", repos: liveOnly(type, result.repositories), cached: result.cached });
    } catch (error) {
      setLive(type.id, { phase: "failed", error: errorText(error) });
    }
  }

  function liveRepos(typeId: string): GitHubRepoSummary[] {
    const live = state.live[typeId];
    return live?.phase === "found" ? live.repos : [];
  }

  void load();

  return {
    state,
    selected,
    load,
    select: (typeId: string | null) =>
      setState((draft) => {
        draft.selectedId = typeId;
      }),
    refreshLive,
    liveRepos,
  };
}
