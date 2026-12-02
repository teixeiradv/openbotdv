import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { setImmediate as yieldToEventLoop } from "node:timers/promises";
import {
  type GitHubRepoDownloadInput,
  type GitHubRepoDownloadResult,
  splitGitHubFullName,
} from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import { type Unzipped, unzip, unzipSync } from "fflate";
import { GITHUB_API, type GitHubRepoApi, githubRepoCall, githubRepoFailure, readLimitedBody } from "./github-repo-api";
import { isUnsafeArchivePath } from "./skill-package";

const CODELOAD = "https://codeload.github.com";
const MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 500 * 1024 * 1024;
const MAX_FILES = 20_000;
const DOWNLOAD_TIMEOUT_MS = 5 * 60 * 1000;
const WRITE_CONCURRENCY = 16;
const NAME_TRIES = 100;
const BATCH_FILES = 500;
const BATCH_BYTES = 16 * 1024 * 1024;

export interface GitHubRepoDownloadDependencies {
  api: GitHubRepoApi;
  agentWorkspace: (agentId: string) => string;
}

function tooLarge(): Error {
  return new Error(sourceText("error.githubRepos.tooLarge", { limit: MAX_DOWNLOAD_BYTES / 1024 / 1024 }));
}

function archiveInvalid(): Error {
  return new Error(
    sourceText("error.githubRepos.archiveInvalid", {
      files: MAX_FILES,
      limit: MAX_EXPANDED_BYTES / 1024 / 1024,
    }),
  );
}

interface ArchiveListing {
  name: string;
  originalSize: number;
}

function listArchive(bytes: Uint8Array): ArchiveListing[] {
  const listing: ArchiveListing[] = [];
  let expanded = 0;
  unzipSync(bytes, {
    filter: (file) => {
      expanded += file.originalSize;
      listing.push({ name: file.name, originalSize: file.originalSize });
      if (listing.length > MAX_FILES || expanded > MAX_EXPANDED_BYTES) throw archiveInvalid();
      return false;
    },
  });
  return listing;
}

function expansionBatches(listing: readonly ArchiveListing[]): Set<string>[] {
  const batches: Set<string>[] = [];
  let batch = new Set<string>();
  let batchBytes = 0;
  for (const file of listing) {
    if (batch.size > 0 && (batch.size >= BATCH_FILES || batchBytes + file.originalSize > BATCH_BYTES)) {
      batches.push(batch);
      batch = new Set<string>();
      batchBytes = 0;
    }
    batch.add(file.name);
    batchBytes += file.originalSize;
  }
  if (batch.size > 0) batches.push(batch);
  return batches;
}

function unzipBatch(bytes: Uint8Array, names: ReadonlySet<string>): Promise<Unzipped> {
  return new Promise((resolveBatch, rejectBatch) => {
    unzip(bytes, { filter: (file) => names.has(file.name) }, (error, files) => {
      if (error) rejectBatch(error);
      else resolveBatch(files);
    });
  });
}

async function expand(bytes: Uint8Array): Promise<Unzipped> {
  try {
    const expanded: Unzipped = {};
    for (const batch of expansionBatches(listArchive(bytes))) {
      await yieldToEventLoop();
      Object.assign(expanded, await unzipBatch(bytes, batch));
    }
    return expanded;
  } catch {
    throw archiveInvalid();
  }
}

interface ArchiveEntry {
  name: string;
  data: Uint8Array;
}

function archiveEntries(raw: Unzipped): { entries: ArchiveEntry[]; wrapper: string | null } {
  const files = Object.entries(raw)
    .map(([name, data]) => ({ name: name.replaceAll("\\", "/"), data }))
    .filter((entry) => !entry.name.endsWith("/"));
  const roots = new Set(files.map((entry) => entry.name.split("/")[0]));
  const wrapper = roots.size === 1 && files.every((entry) => entry.name.includes("/")) ? ([...roots][0] ?? null) : null;
  return {
    wrapper,
    entries: files.map((entry) => ({
      name: wrapper === null ? entry.name : entry.name.slice(wrapper.length + 1),
      data: entry.data,
    })),
  };
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function freeFolder(parent: string, name: string): Promise<string> {
  for (let attempt = 1; attempt <= NAME_TRIES; attempt += 1) {
    const candidate = join(parent, attempt === 1 ? name : `${name}-${attempt}`);
    if (!(await exists(candidate))) return candidate;
  }
  throw new Error(sourceText("error.githubRepos.writeFailed"));
}

function inside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

const WINDOWS_RESERVED_NAME = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\..*)?$/iu;
const WINDOWS_REFUSED_CHARACTER = /[<>:"|?*]/u;

function refusedOnWindows(name: string): boolean {
  if (process.platform !== "win32") return false;
  return name
    .split("/")
    .some(
      (part) =>
        WINDOWS_RESERVED_NAME.test(part) ||
        WINDOWS_REFUSED_CHARACTER.test(part) ||
        part.endsWith(".") ||
        part.endsWith(" "),
    );
}

function fileCall<A>(operation: () => Promise<A>) {
  return githubRepoCall(operation).pipe(
    Effect.mapError(() => githubRepoFailure(sourceText("error.githubRepos.writeFailed"))),
  );
}

function downloadedRef(wrapper: string | null, repo: string, requested: string): string {
  if (requested !== "HEAD" || wrapper === null) return requested;
  const prefix = `${repo}-`;
  return wrapper.startsWith(prefix) && wrapper.length > prefix.length ? wrapper.slice(prefix.length) : requested;
}

export function githubRepoDownload({ api, agentWorkspace }: GitHubRepoDownloadDependencies) {
  const fetchArchive = Effect.fn("GitHubRepoDownload.fetchArchive")(function* (
    owner: string,
    repo: string,
    ref: string,
  ) {
    const path = `${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    const refPath = ref.split("/").map(encodeURIComponent).join("/");
    const options = { accept: "application/zip", timeoutMs: DOWNLOAD_TIMEOUT_MS };
    let answer = yield* api.request(`${CODELOAD}/${path}/zip/${refPath}`, { ...options, anonymous: true });
    if (answer.outcome === "missing")
      answer = yield* api.request(`${GITHUB_API}/repos/${path}/zipball/${refPath}`, options);
    if (answer.outcome === "missing") return yield* githubRepoFailure(sourceText("error.githubRepos.notFound"));
    if (answer.outcome === "rate-limited") return yield* githubRepoFailure(sourceText("error.githubRepos.rateLimited"));
    const response = answer.response;
    return yield* githubRepoCall(() => readLimitedBody(response, MAX_DOWNLOAD_BYTES, tooLarge));
  });

  const download = Effect.fn("GitHubRepoDownload.download")(function* (input: GitHubRepoDownloadInput) {
    const parts = splitGitHubFullName(input.fullName);
    if (!parts) return yield* githubRepoFailure(sourceText("error.githubRepos.notFound"));
    const workspace = yield* githubRepoCall(async () => resolve(agentWorkspace(input.agentId))).pipe(
      Effect.mapError(() => githubRepoFailure(sourceText("error.githubRepos.agentMissing"))),
    );
    const ref = input.ref ?? "HEAD";
    const bytes = yield* fetchArchive(parts.owner, parts.repo, ref);
    const { entries, wrapper } = archiveEntries(yield* githubRepoCall(() => expand(bytes)));
    if (entries.length === 0) return yield* githubRepoFailure(sourceText("error.githubRepos.empty"));
    const staging = join(workspace, `.openbot-download-${randomUUID()}`);
    const written = yield* Effect.gen(function* () {
      yield* fileCall(() => mkdir(staging, { recursive: true }));
      let skipped = 0;
      let total = 0;
      let files = 0;
      const safe: ArchiveEntry[] = [];
      for (const entry of entries) {
        const target = resolve(staging, entry.name);
        if (isUnsafeArchivePath(entry.name) || refusedOnWindows(entry.name) || !inside(staging, target)) skipped += 1;
        else safe.push(entry);
      }
      yield* Effect.forEach(
        safe,
        (entry) =>
          Effect.promise(async () => {
            const target = resolve(staging, entry.name);
            try {
              await mkdir(dirname(target), { recursive: true });
              await writeFile(target, entry.data);
              files += 1;
              total += entry.data.byteLength;
            } catch {
              skipped += 1;
            }
          }),
        { concurrency: WRITE_CONCURRENCY, discard: true },
      );
      if (files === 0) return yield* githubRepoFailure(sourceText("error.githubRepos.writeFailed"));
      const destination = yield* fileCall(() => freeFolder(workspace, input.folderName ?? parts.repo));
      yield* fileCall(() => rename(staging, destination));
      const result: GitHubRepoDownloadResult = {
        fullName: input.fullName,
        ref: downloadedRef(wrapper, parts.repo, ref),
        path: destination,
        files,
        bytes: total,
        skipped,
      };
      return result;
    }).pipe(
      Effect.onError(() => Effect.promise(() => rm(staging, { recursive: true, force: true }).catch(() => undefined))),
    );
    return written;
  });

  return { download };
}

export type GitHubRepoDownloadService = ReturnType<typeof githubRepoDownload>;
