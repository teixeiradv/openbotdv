import {
  GITHUB_REPO_LIMITS,
  type GitHubRepoSearchInput,
  type GitHubRepoSearchResult,
  type GitHubRepoSummary,
  type GitHubRepoTree,
  type GitHubRepoTreeEntry,
  type GitHubRepoTreeInput,
  splitGitHubFullName,
} from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import { z } from "zod";
import { GITHUB_API, type GitHubRepoApi, githubRepoFailure } from "./github-repo-api";

const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_ENTRIES = 64;
const DEFAULT_LIMIT = 20;
const SEARCH_RESULT_CAP = 1000;

const repositorySchema = z.object({
  full_name: z.string(),
  html_url: z.string(),
  description: z.string().nullable().optional(),
  stargazers_count: z.number().optional(),
  license: z.object({ spdx_id: z.string().nullable().optional(), name: z.string().nullable().optional() }).nullish(),
  pushed_at: z.string().nullable().optional(),
  language: z.string().nullable().optional(),
  archived: z.boolean().optional(),
  default_branch: z.string().optional(),
  topics: z.array(z.string()).optional(),
});

const searchSchema = z.object({
  total_count: z.number(),
  items: z.array(z.unknown()),
});

const treeSchema = z.object({
  truncated: z.boolean().optional(),
  tree: z.array(z.unknown()),
});

const treeEntrySchema = z.object({
  path: z.string(),
  type: z.string(),
  size: z.number().optional(),
});

type RepositoryRecord = z.infer<typeof repositorySchema>;

function clip(text: string | null | undefined, limit: number): string | null {
  if (text === null || text === undefined) return null;
  return text.length > limit ? text.slice(0, limit) : text;
}

function licenseName(license: RepositoryRecord["license"]): string | null {
  if (!license) return null;
  const spdx = license.spdx_id;
  if (spdx && spdx !== "NOASSERTION") return clip(spdx, GITHUB_REPO_LIMITS.topic * 4);
  return clip(license.name, GITHUB_REPO_LIMITS.topic * 4);
}

function githubRepoSummary(value: unknown): GitHubRepoSummary | null {
  const parsed = repositorySchema.safeParse(value);
  if (!parsed.success) return null;
  const record = parsed.data;
  if (!splitGitHubFullName(record.full_name) || record.full_name.length > GITHUB_REPO_LIMITS.fullName) return null;
  return {
    fullName: record.full_name,
    url: clip(record.html_url, GITHUB_REPO_LIMITS.url) ?? `https://github.com/${record.full_name}`,
    description: clip(record.description, GITHUB_REPO_LIMITS.description),
    stars: record.stargazers_count ?? 0,
    license: licenseName(record.license),
    pushedAt: clip(record.pushed_at, 64),
    language: clip(record.language, GITHUB_REPO_LIMITS.topic * 2),
    archived: record.archived ?? false,
    defaultBranch: clip(record.default_branch, GITHUB_REPO_LIMITS.ref) || "HEAD",
    topics: (record.topics ?? [])
      .filter((topic) => topic.length <= GITHUB_REPO_LIMITS.topic)
      .slice(0, GITHUB_REPO_LIMITS.topics),
  };
}

function searchSort(input: GitHubRepoSearchInput): string {
  const sort = input.sort ?? "stars";
  return sort === "best-match" ? "" : `&sort=${sort}&order=desc`;
}

export function githubRepoSearch(api: GitHubRepoApi, now: () => number = Date.now) {
  const cache = new Map<string, { at: number; value: GitHubRepoSearchResult | GitHubRepoTree }>();

  function cached(key: string): GitHubRepoSearchResult | GitHubRepoTree | null {
    const entry = cache.get(key);
    if (!entry) return null;
    if (now() - entry.at > CACHE_TTL_MS) {
      cache.delete(key);
      return null;
    }
    return entry.value;
  }

  function remember(key: string, value: GitHubRepoSearchResult | GitHubRepoTree) {
    cache.delete(key);
    cache.set(key, { at: now(), value });
    while (cache.size > CACHE_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  }

  const search = Effect.fn("GitHubRepoSearch.search")(function* (input: GitHubRepoSearchInput) {
    const limit = input.limit ?? DEFAULT_LIMIT;
    const page = input.page ?? 1;
    const key = `search\n${input.query.trim()}\n${input.sort ?? "stars"}\n${limit}\n${page}\n${input.includeArchived === true}`;
    const hit = cached(key);
    if (hit && hit.outcome === "found" && "repositories" in hit) {
      const result: GitHubRepoSearchResult = { ...hit, cached: true };
      return result;
    }
    const query = encodeURIComponent(input.query.trim());
    const answer = yield* api.request(
      `${GITHUB_API}/search/repositories?q=${query}${searchSort(input)}&per_page=${limit}&page=${page}`,
    );
    if (answer.outcome === "rate-limited") {
      const limited: GitHubRepoSearchResult = answer;
      return limited;
    }
    if (answer.outcome === "missing") return yield* githubRepoFailure(sourceText("error.githubRepos.unavailable"));
    const body = searchSchema.safeParse(yield* api.json(answer.response));
    if (!body.success) return yield* githubRepoFailure(sourceText("error.githubRepos.unavailable"));
    const seen = new Set<string>();
    const repositories: GitHubRepoSummary[] = [];
    for (const item of body.data.items) {
      const repository = githubRepoSummary(item);
      if (!repository || seen.has(repository.fullName.toLowerCase())) continue;
      if (repository.archived && input.includeArchived !== true) continue;
      seen.add(repository.fullName.toLowerCase());
      repositories.push(repository);
      if (repositories.length >= limit) break;
    }
    const result: GitHubRepoSearchResult = {
      outcome: "found",
      repositories,
      total: body.data.total_count,
      page,
      hasMore:
        page < GITHUB_REPO_LIMITS.searchPages &&
        page * limit < Math.min(body.data.total_count, SEARCH_RESULT_CAP) &&
        body.data.items.length >= limit,
      fetchedAt: new Date(now()).toISOString(),
      cached: false,
      authenticated: answer.authenticated,
    };
    remember(key, result);
    return result;
  });

  const repository = Effect.fn("GitHubRepoSearch.repository")(function* (fullName: string) {
    const parts = splitGitHubFullName(fullName);
    if (!parts) return yield* githubRepoFailure(sourceText("error.githubRepos.notFound"));
    const answer = yield* api.request(
      `${GITHUB_API}/repos/${encodeURIComponent(parts.owner)}/${encodeURIComponent(parts.repo)}`,
    );
    if (answer.outcome === "missing") return yield* githubRepoFailure(sourceText("error.githubRepos.notFound"));
    if (answer.outcome === "rate-limited") return answer;
    const summary = githubRepoSummary(yield* api.json(answer.response));
    if (!summary) return yield* githubRepoFailure(sourceText("error.githubRepos.unavailable"));
    return summary;
  });

  const tree = Effect.fn("GitHubRepoSearch.tree")(function* (input: GitHubRepoTreeInput) {
    const key = `tree\n${input.fullName.toLowerCase()}\n${input.ref ?? ""}`;
    const hit = cached(key);
    if (hit && hit.outcome === "found" && "entries" in hit) return hit;
    const parts = splitGitHubFullName(input.fullName);
    if (!parts) return yield* githubRepoFailure(sourceText("error.githubRepos.notFound"));
    let ref = input.ref;
    if (ref === undefined) {
      const found = yield* repository(input.fullName);
      if ("outcome" in found) {
        const limited: GitHubRepoTree = found;
        return limited;
      }
      ref = found.defaultBranch;
    }
    const answer = yield* api.request(
      `${GITHUB_API}/repos/${encodeURIComponent(parts.owner)}/${encodeURIComponent(parts.repo)}/git/trees/${encodeURIComponent(ref)}?recursive=1`,
    );
    if (answer.outcome === "missing") return yield* githubRepoFailure(sourceText("error.githubRepos.notFound"));
    if (answer.outcome === "rate-limited") {
      const limited: GitHubRepoTree = answer;
      return limited;
    }
    const body = treeSchema.safeParse(yield* api.json(answer.response));
    if (!body.success) return yield* githubRepoFailure(sourceText("error.githubRepos.unavailable"));
    const entries: GitHubRepoTreeEntry[] = [];
    let cut = false;
    for (const item of body.data.tree) {
      if (entries.length >= GITHUB_REPO_LIMITS.treeEntries) {
        cut = true;
        break;
      }
      const entry = treeEntrySchema.safeParse(item);
      if (!entry.success || entry.data.path.length > GITHUB_REPO_LIMITS.path) continue;
      if (entry.data.type !== "blob" && entry.data.type !== "tree") continue;
      entries.push({
        path: entry.data.path,
        kind: entry.data.type === "tree" ? "folder" : "file",
        size: entry.data.size ?? 0,
      });
    }
    const result: GitHubRepoTree = {
      outcome: "found",
      fullName: input.fullName,
      ref,
      entries,
      truncated: (body.data.truncated ?? false) || cut,
    };
    remember(key, result);
    return result;
  });

  return { search, tree, repository };
}

export type GitHubRepoSearchService = ReturnType<typeof githubRepoSearch>;
