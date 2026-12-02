import type {
  GitHubRepoDownloadProgress,
  GitHubRepoDownloadResult,
  GitHubRepoSummary,
  InfraCatalogRepo,
} from "@openbot/contracts/ipc";
import { createStore } from "solid-js";
import type { InfraCatalogPort } from "./infra-catalog-port";
import { classifyRepoTree, type RepoClassification } from "./infra-orchestrator-classify";

export interface RepoRow {
  fullName: string;
  url: string;
  description: string | null;
  stars: number;
  license: string | null;
  pushedAt: string | null;
  language: string | null;
  defaultBranch: string | null;
  topics: readonly string[];
  stack: string | null;
}

export function liveRepoRow(repo: GitHubRepoSummary): RepoRow {
  return {
    fullName: repo.fullName,
    url: repo.url,
    description: repo.description,
    stars: repo.stars,
    license: repo.license,
    pushedAt: repo.pushedAt,
    language: repo.language,
    defaultBranch: repo.defaultBranch === "HEAD" ? null : repo.defaultBranch,
    topics: repo.topics,
    stack: null,
  };
}

export function curatedRepoRow(repo: InfraCatalogRepo): RepoRow {
  return {
    fullName: repo.fullName,
    url: repo.url,
    description: repo.summary,
    stars: repo.stars,
    license: repo.license,
    pushedAt: repo.pushedAt,
    language: null,
    defaultBranch: null,
    topics: [],
    stack: repo.stack,
  };
}

export type RepoAnalysis =
  | { phase: "loading" }
  | { phase: "found"; ref: string; classification: RepoClassification }
  | { phase: "limited"; resetAt: string | null }
  | { phase: "failed"; error: string };

export interface CloneState {
  repo: RepoRow | null;
  ref: string | null;
  agentId: string;
  operationId: string | null;
  progress: GitHubRepoDownloadProgress | null;
  error: string | null;
}

type ActionsPort = Pick<InfraCatalogPort, "githubRepos">;

export type CloneOutcome =
  | { kind: "done"; result: GitHubRepoDownloadResult }
  | { kind: "cancelled" }
  | { kind: "failed" };

export function createRepoActions(port: () => ActionsPort) {
  const [analyses, setAnalyses] = createStore<Record<string, RepoAnalysis>>({});
  const [clone, setClone] = createStore<CloneState>({
    repo: null,
    ref: null,
    agentId: "",
    operationId: null,
    progress: null,
    error: null,
  });

  let activeOperation: string | null = null;
  const stopProgress = port().githubRepos.onDownloadProgress((progress) => {
    if (progress.operationId !== activeOperation) return;
    setClone((draft) => {
      draft.progress = progress;
    });
  });

  async function analyze(row: RepoRow, errorText: (error: unknown) => string) {
    const key = row.fullName;
    const current = analyses[key];
    if (current?.phase === "loading" || current?.phase === "found") return;
    setAnalyses((draft) => {
      draft[key] = { phase: "loading" };
    });
    try {
      const tree = await port().githubRepos.tree(
        row.defaultBranch ? { fullName: row.fullName, ref: row.defaultBranch } : { fullName: row.fullName },
      );
      const next: RepoAnalysis =
        tree.outcome === "rate-limited"
          ? { phase: "limited", resetAt: tree.resetAt }
          : { phase: "found", ref: tree.ref, classification: classifyRepoTree(tree.entries, tree.truncated) };
      setAnalyses((draft) => {
        draft[key] = next;
      });
    } catch (error) {
      const message = errorText(error);
      setAnalyses((draft) => {
        draft[key] = { phase: "failed", error: message };
      });
    }
  }

  function forget(fullName: string) {
    setAnalyses((draft) => {
      delete draft[fullName];
    });
  }

  function openClone(row: RepoRow, ref: string | null) {
    if (activeOperation !== null) return;
    setClone((draft) => {
      draft.repo = row;
      draft.ref = ref;
      draft.error = null;
      draft.progress = null;
    });
  }

  function setCloneAgent(agentId: string) {
    setClone((draft) => {
      draft.agentId = agentId;
    });
  }

  let cancelRequested = false;

  function closeClone() {
    const operationId = activeOperation;
    if (operationId !== null) {
      cancelRequested = true;
      void port()
        .githubRepos.cancelDownload({ operationId })
        .catch(() => undefined);
      return;
    }
    setClone((draft) => {
      draft.repo = null;
      draft.error = null;
      draft.progress = null;
    });
  }

  async function runClone(agentId: string, errorText: (error: unknown) => string): Promise<CloneOutcome> {
    const repo = clone.repo;
    if (!repo || !agentId || activeOperation !== null) return { kind: "failed" };
    const operationId = crypto.randomUUID();
    const ref = clone.ref;
    activeOperation = operationId;
    cancelRequested = false;
    setClone((draft) => {
      draft.operationId = operationId;
      draft.error = null;
      draft.progress = { operationId, phase: "starting", percent: null, bytes: 0 };
    });
    try {
      const result = await port().githubRepos.download({
        fullName: repo.fullName,
        agentId,
        operationId,
        ...(ref ? { ref } : {}),
      });
      activeOperation = null;
      setClone((draft) => {
        draft.operationId = null;
        draft.repo = null;
        draft.progress = null;
      });
      return { kind: "done", result };
    } catch (error) {
      const message = errorText(error);
      const stopped = cancelRequested;
      activeOperation = null;
      setClone((draft) => {
        draft.operationId = null;
        draft.progress = null;
        if (stopped) draft.repo = null;
        else draft.error = message;
      });
      return stopped ? { kind: "cancelled" } : { kind: "failed" };
    }
  }

  return {
    analyses,
    analyze,
    forget,
    clone,
    openClone,
    setCloneAgent,
    closeClone,
    runClone,
    dispose: stopProgress,
  };
}

export type RepoActions = ReturnType<typeof createRepoActions>;
