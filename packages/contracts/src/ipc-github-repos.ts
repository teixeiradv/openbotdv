import { integerInRange, isBoundedString, isIdentifier, isNullableBoundedString } from "./ipc-bounded-values";
import { isGithubOwner, isGithubRepo } from "./ipc-github-skills";
import { isBoolean, isDynamicRecord, isNumber, isOneOf, isString } from "./runtime-values";

export const GITHUB_REPO_LIMITS = {
  query: 256,
  fullName: 140,
  ref: 255,
  folderName: 100,
  description: 1_000,
  url: 2_048,
  topic: 50,
  topics: 20,
  path: 4_096,
  searchResults: 50,
  searchPages: 10,
  treeEntries: 5_000,
  fileBytes: 262_144,
} as const;

export const GITHUB_REPO_SEARCH_SORTS = ["stars", "updated", "best-match"] as const;
export type GitHubRepoSearchSort = (typeof GITHUB_REPO_SEARCH_SORTS)[number];

export interface GitHubRepoSummary {
  fullName: string;
  url: string;
  description: string | null;
  stars: number;
  license: string | null;
  pushedAt: string | null;
  language: string | null;
  archived: boolean;
  defaultBranch: string;
  topics: string[];
}

export interface GitHubRepoSearchInput {
  query: string;
  sort?: GitHubRepoSearchSort;
  limit?: number;
  page?: number;
  includeArchived?: boolean;
}

export type GitHubRepoSearchResult =
  | {
      outcome: "found";
      repositories: GitHubRepoSummary[];
      total: number;
      page: number;
      hasMore: boolean;
      fetchedAt: string;
      cached: boolean;
      authenticated: boolean;
    }
  | { outcome: "rate-limited"; resetAt: string | null; authenticated: boolean };

export interface GitHubRepoTreeInput {
  fullName: string;
  ref?: string;
}

export interface GitHubRepoTreeEntry {
  path: string;
  kind: "file" | "folder";
  size: number;
}

export type GitHubRepoTree =
  | { outcome: "found"; fullName: string; ref: string; entries: GitHubRepoTreeEntry[]; truncated: boolean }
  | { outcome: "rate-limited"; resetAt: string | null; authenticated: boolean };

export interface GitHubRepoDownloadInput {
  fullName: string;
  agentId: string;
  ref?: string;
  folderName?: string;
  operationId?: string;
}

export const GITHUB_REPO_DOWNLOAD_PHASES = ["starting", "downloading", "extracting", "finishing"] as const;
export type GitHubRepoDownloadPhase = (typeof GITHUB_REPO_DOWNLOAD_PHASES)[number];

export interface GitHubRepoDownloadProgress {
  operationId: string;
  phase: GitHubRepoDownloadPhase;
  percent: number | null;
  bytes: number;
}

export interface GitHubRepoDownloadCancelInput {
  operationId: string;
}

export interface GitHubRepoDownloadResult {
  fullName: string;
  ref: string;
  path: string;
  files: number;
  bytes: number;
  skipped: number;
  method: "git" | "archive";
}

export interface GitHubRepoFileInput {
  fullName: string;
  path: string;
  ref: string;
}

export type GitHubRepoFile =
  | { outcome: "found"; fullName: string; ref: string; path: string; text: string }
  | { outcome: "rate-limited"; resetAt: string | null; authenticated: boolean };

export function splitGitHubFullName(fullName: string): { owner: string; repo: string } | null {
  const [owner = "", repo = "", ...rest] = fullName.split("/");
  if (rest.length > 0 || !isGithubOwner(owner) || !isGithubRepo(repo) || repo === "." || repo === "..") return null;
  return { owner, repo };
}

function isGitHubFullName(value: unknown): value is string {
  return isBoundedString(value, GITHUB_REPO_LIMITS.fullName) && splitGitHubFullName(value) !== null;
}

function isGitHubRef(value: unknown): value is string {
  return (
    isBoundedString(value, GITHUB_REPO_LIMITS.ref) &&
    value.length > 0 &&
    !value.startsWith("/") &&
    !value.split("/").some((part) => part === "" || part === "." || part === "..")
  );
}

function isGitHubRepoFilePath(value: unknown): value is string {
  return (
    isBoundedString(value, GITHUB_REPO_LIMITS.path) &&
    value.length > 0 &&
    !value.startsWith("/") &&
    !value.includes("\\") &&
    !value.split("/").some((part) => part === "" || part === "." || part === "..")
  );
}

function isFolderName(value: unknown): value is string {
  return (
    isBoundedString(value, GITHUB_REPO_LIMITS.folderName) &&
    /^[A-Za-z0-9._ -]+$/u.test(value) &&
    value.trim() !== "" &&
    value !== "." &&
    value !== ".."
  );
}

export function isGitHubRepoSearchInput(value: unknown): value is GitHubRepoSearchInput {
  return (
    isDynamicRecord(value) &&
    isBoundedString(value.query, GITHUB_REPO_LIMITS.query) &&
    value.query.trim().length > 0 &&
    (value.sort === undefined || isOneOf(GITHUB_REPO_SEARCH_SORTS, value.sort)) &&
    (value.limit === undefined || integerInRange(value.limit, 1, GITHUB_REPO_LIMITS.searchResults)) &&
    (value.page === undefined || integerInRange(value.page, 1, GITHUB_REPO_LIMITS.searchPages)) &&
    (value.includeArchived === undefined || isBoolean(value.includeArchived))
  );
}

export function isGitHubRepoTreeInput(value: unknown): value is GitHubRepoTreeInput {
  return (
    isDynamicRecord(value) && isGitHubFullName(value.fullName) && (value.ref === undefined || isGitHubRef(value.ref))
  );
}

export function isGitHubRepoFileInput(value: unknown): value is GitHubRepoFileInput {
  return (
    isDynamicRecord(value) &&
    isGitHubFullName(value.fullName) &&
    isGitHubRepoFilePath(value.path) &&
    isGitHubRef(value.ref)
  );
}

export function isGitHubRepoDownloadInput(value: unknown): value is GitHubRepoDownloadInput {
  return (
    isDynamicRecord(value) &&
    isGitHubFullName(value.fullName) &&
    isIdentifier(value.agentId) &&
    (value.ref === undefined || isGitHubRef(value.ref)) &&
    (value.folderName === undefined || isFolderName(value.folderName)) &&
    (value.operationId === undefined || isIdentifier(value.operationId))
  );
}

export function isGitHubRepoDownloadCancelInput(value: unknown): value is GitHubRepoDownloadCancelInput {
  return isDynamicRecord(value) && isIdentifier(value.operationId);
}

export function isGitHubRepoDownloadProgress(value: unknown): value is GitHubRepoDownloadProgress {
  return (
    isDynamicRecord(value) &&
    isIdentifier(value.operationId) &&
    isOneOf(GITHUB_REPO_DOWNLOAD_PHASES, value.phase) &&
    (value.percent === null || integerInRange(value.percent, 0, 100)) &&
    isNumber(value.bytes)
  );
}

export function isGitHubRepoSummary(value: unknown): value is GitHubRepoSummary {
  return (
    isDynamicRecord(value) &&
    isGitHubFullName(value.fullName) &&
    isBoundedString(value.url, GITHUB_REPO_LIMITS.url) &&
    isNullableBoundedString(value.description, GITHUB_REPO_LIMITS.description) &&
    isNumber(value.stars) &&
    isNullableBoundedString(value.license, GITHUB_REPO_LIMITS.topic * 4) &&
    isNullableBoundedString(value.pushedAt, 64) &&
    isNullableBoundedString(value.language, GITHUB_REPO_LIMITS.topic * 2) &&
    isBoolean(value.archived) &&
    isGitHubRef(value.defaultBranch) &&
    Array.isArray(value.topics) &&
    value.topics.length <= GITHUB_REPO_LIMITS.topics &&
    value.topics.every((topic) => isBoundedString(topic, GITHUB_REPO_LIMITS.topic))
  );
}

function isRateLimited(value: { outcome?: unknown; resetAt?: unknown; authenticated?: unknown }): boolean {
  return (
    value.outcome === "rate-limited" && isNullableBoundedString(value.resetAt, 64) && isBoolean(value.authenticated)
  );
}

export function isGitHubRepoSearchResult(value: unknown): value is GitHubRepoSearchResult {
  if (!isDynamicRecord(value)) return false;
  if (value.outcome !== "found") return isRateLimited(value);
  return (
    Array.isArray(value.repositories) &&
    value.repositories.length <= GITHUB_REPO_LIMITS.searchResults &&
    value.repositories.every(isGitHubRepoSummary) &&
    isNumber(value.total) &&
    integerInRange(value.page, 1, GITHUB_REPO_LIMITS.searchPages) &&
    isBoolean(value.hasMore) &&
    isString(value.fetchedAt) &&
    isBoolean(value.cached) &&
    isBoolean(value.authenticated)
  );
}

function isGitHubRepoTreeEntry(value: unknown): value is GitHubRepoTreeEntry {
  return (
    isDynamicRecord(value) &&
    isBoundedString(value.path, GITHUB_REPO_LIMITS.path) &&
    (value.kind === "file" || value.kind === "folder") &&
    isNumber(value.size)
  );
}

export function isGitHubRepoTree(value: unknown): value is GitHubRepoTree {
  if (!isDynamicRecord(value)) return false;
  if (value.outcome !== "found") return isRateLimited(value);
  return (
    isGitHubFullName(value.fullName) &&
    isGitHubRef(value.ref) &&
    Array.isArray(value.entries) &&
    value.entries.length <= GITHUB_REPO_LIMITS.treeEntries &&
    value.entries.every(isGitHubRepoTreeEntry) &&
    isBoolean(value.truncated)
  );
}

export function isGitHubRepoDownloadResult(value: unknown): value is GitHubRepoDownloadResult {
  return (
    isDynamicRecord(value) &&
    isGitHubFullName(value.fullName) &&
    isGitHubRef(value.ref) &&
    isBoundedString(value.path, GITHUB_REPO_LIMITS.path) &&
    isNumber(value.files) &&
    isNumber(value.bytes) &&
    isNumber(value.skipped) &&
    (value.method === "git" || value.method === "archive")
  );
}

export function isGitHubRepoFile(value: unknown): value is GitHubRepoFile {
  if (!isDynamicRecord(value)) return false;
  if (value.outcome !== "found") return isRateLimited(value);
  return (
    isGitHubFullName(value.fullName) &&
    isGitHubRef(value.ref) &&
    isGitHubRepoFilePath(value.path) &&
    isBoundedString(value.text, GITHUB_REPO_LIMITS.fileBytes)
  );
}
