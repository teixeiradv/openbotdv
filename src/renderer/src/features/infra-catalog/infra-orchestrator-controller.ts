import type { GitHubRepoSearchSort } from "@openbot/contracts/ipc";
import { createStore } from "solid-js";
import type { InfraCatalogPort } from "./infra-catalog-port";
import { ORCHESTRATOR_PRESETS } from "./infra-orchestrator-search";
import { createRepoSearch, liveQuery } from "./infra-repo-search";

export function createOrchestratorController(
  port: () => Pick<InfraCatalogPort, "githubRepos">,
  errorText: (error: unknown) => string,
) {
  const [state, setState] = createStore<{ presetId: string | null; text: string; sort: GitHubRepoSearchSort }>({
    presetId: ORCHESTRATOR_PRESETS[0]?.id ?? null,
    text: "",
    sort: "stars",
  });
  const search = createRepoSearch(port, errorText);

  let current = { presetId: state.presetId, text: state.text, sort: state.sort };

  function query(): string {
    const text = current.text.trim();
    if (text) return liveQuery(text);
    const preset = ORCHESTRATOR_PRESETS.find((candidate) => candidate.id === current.presetId);
    return preset ? liveQuery(preset.query) : "";
  }

  function update(next: Partial<typeof current>) {
    current = { ...current, ...next };
    const snapshot = current;
    setState((draft) => {
      draft.presetId = snapshot.presetId;
      draft.text = snapshot.text;
      draft.sort = snapshot.sort;
    });
  }

  function choosePreset(presetId: string) {
    update({ presetId, text: "" });
    search.run(query(), current.sort);
  }

  function setText(text: string) {
    update({
      text,
      presetId: text.trim() ? null : (current.presetId ?? ORCHESTRATOR_PRESETS[0]?.id ?? null),
    });
    search.schedule(query(), current.sort);
  }

  function setSort(sort: GitHubRepoSearchSort) {
    update({ sort });
    search.run(query(), sort);
  }

  function start() {
    if (search.state.phase === "idle") search.run(query(), current.sort);
  }

  return { state, search, choosePreset, setText, setSort, start, dispose: search.dispose };
}

export type OrchestratorController = ReturnType<typeof createOrchestratorController>;
