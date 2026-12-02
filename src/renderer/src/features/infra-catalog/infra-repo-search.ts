import { GITHUB_REPO_LIMITS, type GitHubRepoSearchSort, type GitHubRepoSummary } from "@openbot/contracts/ipc";
import { createStore } from "solid-js";
import type { InfraCatalogPort } from "./infra-catalog-port";

export const REPO_PAGE_SIZE = 20;
const DEBOUNCE_MS = 450;
const DAY_MS = 24 * 60 * 60 * 1000;
export const STALE_DAYS = 180;
const FRESH_DAYS = 365;

export type RepoSearchPhase = "idle" | "loading" | "ready" | "limited" | "failed";

export interface RepoSearchState {
  query: string;
  sort: GitHubRepoSearchSort;
  phase: RepoSearchPhase;
  repos: GitHubRepoSummary[];
  total: number;
  page: number;
  hasMore: boolean;
  loadingMore: boolean;
  resetAt: string | null;
  authenticated: boolean | null;
  cached: boolean;
  error: string | null;
}

type SearchPort = Pick<InfraCatalogPort, "githubRepos">;

function freshSince(now: number): string {
  return new Date(now - FRESH_DAYS * DAY_MS).toISOString().slice(0, 10);
}

export function liveQuery(text: string, now: number = Date.now()): string {
  const query = text.trim().replace(/\s+/gu, " ");
  if (!query) return "";
  const filters = [
    /\barchived:/u.test(query) ? null : "archived:false",
    /\bfork:/u.test(query) ? null : "fork:false",
    /\bpushed:/u.test(query) ? null : `pushed:>${freshSince(now)}`,
  ].filter((filter) => filter !== null);
  return `${query} ${filters.join(" ")}`.trim().slice(0, GITHUB_REPO_LIMITS.query);
}

export function isStaleRepo(pushedAt: string | null, now: number = Date.now()): boolean {
  if (!pushedAt) return false;
  const time = Date.parse(pushedAt);
  return !Number.isNaN(time) && now - time > STALE_DAYS * DAY_MS;
}

function mergeRepos(current: readonly GitHubRepoSummary[], next: readonly GitHubRepoSummary[]): GitHubRepoSummary[] {
  const seen = new Set(current.map((repo) => repo.fullName.toLowerCase()));
  return [...current, ...next.filter((repo) => !seen.has(repo.fullName.toLowerCase()) && !repo.archived)];
}

export function createRepoSearch(port: () => SearchPort, errorText: (error: unknown) => string) {
  const [state, setState] = createStore<RepoSearchState>({
    query: "",
    sort: "stars",
    phase: "idle",
    repos: [],
    total: 0,
    page: 0,
    hasMore: false,
    loadingMore: false,
    resetAt: null,
    authenticated: null,
    cached: false,
    error: null,
  });
  let request = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function cancelPending() {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  }

  async function fetchPage(query: string, sort: GitHubRepoSearchSort, page: number) {
    const id = ++request;
    setState((draft) => {
      draft.error = null;
      if (page === 1) {
        draft.phase = "loading";
        draft.query = query;
        draft.sort = sort;
      } else draft.loadingMore = true;
    });
    try {
      const result = await port().githubRepos.search({ query, sort, page, limit: REPO_PAGE_SIZE });
      if (id !== request) return;
      setState((draft) => {
        draft.loadingMore = false;
        draft.authenticated = result.authenticated;
        if (result.outcome === "rate-limited") {
          draft.resetAt = result.resetAt;
          if (page === 1) draft.phase = "limited";
          else draft.hasMore = false;
          return;
        }
        draft.phase = "ready";
        draft.repos = page === 1 ? mergeRepos([], result.repositories) : mergeRepos(draft.repos, result.repositories);
        draft.total = result.total;
        draft.page = result.page;
        draft.hasMore = result.hasMore;
        draft.cached = result.cached;
        draft.resetAt = null;
      });
    } catch (error) {
      if (id !== request) return;
      const message = errorText(error);
      setState((draft) => {
        draft.loadingMore = false;
        if (page === 1) draft.phase = "failed";
        draft.error = message;
      });
    }
  }

  function run(query: string, sort: GitHubRepoSearchSort = state.sort) {
    cancelPending();
    const trimmed = query.trim();
    if (!trimmed) {
      request += 1;
      setState((draft) => {
        draft.phase = "idle";
        draft.query = "";
        draft.repos = [];
        draft.hasMore = false;
        draft.loadingMore = false;
        draft.error = null;
      });
      return;
    }
    void fetchPage(trimmed, sort, 1);
  }

  function schedule(query: string, sort: GitHubRepoSearchSort = state.sort) {
    cancelPending();
    timer = setTimeout(() => {
      timer = undefined;
      run(query, sort);
    }, DEBOUNCE_MS);
  }

  function loadMore() {
    if (state.phase !== "ready" || !state.hasMore || state.loadingMore) return;
    void fetchPage(state.query, state.sort, state.page + 1);
  }

  function retry() {
    if (state.query) void fetchPage(state.query, state.sort, 1);
  }

  return {
    state,
    run,
    schedule,
    loadMore,
    retry,
    dispose: () => {
      cancelPending();
      request += 1;
    },
  };
}

export type RepoSearch = ReturnType<typeof createRepoSearch>;
