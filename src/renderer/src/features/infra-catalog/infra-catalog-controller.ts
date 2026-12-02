import type { InfraCatalog, InfraCatalogType } from "@openbot/contracts/ipc";
import { createMemo, createStore } from "solid-js";
import type { InfraCatalogPort } from "./infra-catalog-port";
import { createRepoSearch, liveQuery, type RepoSearch } from "./infra-repo-search";

export function createInfraCatalogController(port: () => InfraCatalogPort, errorText: (error: unknown) => string) {
  const [state, setState] = createStore<{
    phase: "loading" | "ready" | "failed";
    catalog: InfraCatalog | null;
    selectedId: string | null;
  }>({ phase: "loading", catalog: null, selectedId: null });
  const searches = new Map<string, RepoSearch>();
  const freeSearch = createRepoSearch(port, errorText);
  let loading = false;

  async function load() {
    if (loading) return;
    loading = true;
    if (state.phase !== "loading")
      setState((draft) => {
        draft.phase = "loading";
      });
    try {
      const catalog = await port().infraCatalog.list();
      const selectedId = state.selectedId ?? catalog.types[0]?.id ?? null;
      setState((draft) => {
        draft.catalog = catalog;
        draft.phase = "ready";
        draft.selectedId = selectedId;
      });
      const first = catalog.types.find((type) => type.id === selectedId);
      if (first) startTypeSearch(first);
    } catch {
      setState((draft) => {
        draft.phase = "failed";
      });
    } finally {
      loading = false;
    }
  }

  const selected = createMemo(() => state.catalog?.types.find((type) => type.id === state.selectedId) ?? null);

  function typeSearch(type: InfraCatalogType): RepoSearch {
    const known = searches.get(type.id);
    if (known) return known;
    const search = createRepoSearch(port, errorText);
    searches.set(type.id, search);
    return search;
  }

  function startTypeSearch(type: InfraCatalogType) {
    const search = typeSearch(type);
    if (search.state.phase === "idle") search.run(liveQuery(type.searchQuery));
  }

  return {
    state,
    selected,
    load,
    freeSearch,
    typeSearch,
    startTypeSearch,
    select: (typeId: string) => {
      setState((draft) => {
        draft.selectedId = typeId;
      });
      const type = state.catalog?.types.find((candidate) => candidate.id === typeId);
      if (type) startTypeSearch(type);
    },
    dispose: () => {
      freeSearch.dispose();
      for (const search of searches.values()) search.dispose();
    },
  };
}

export type InfraCatalogController = ReturnType<typeof createInfraCatalogController>;
