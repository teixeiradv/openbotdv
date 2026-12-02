import { randomUUID } from "node:crypto";
import { mkdir, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { setImmediate as yieldToEventLoop } from "node:timers/promises";
import {
  type GitHubRepoDownloadInput,
  type GitHubRepoDownloadPhase,
  type GitHubRepoDownloadResult,
  splitGitHubFullName,
} from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import { type Unzipped, unzip, unzipSync } from "fflate";
import { GITHUB_API, type GitHubRepoApi, githubRepoCall, githubRepoFailure } from "./github-repo-api";
import { GitCloneAborted, gitClone, hasGit } from "./github-repo-git";
import { isUnsafeArchivePath } from "./skill-package";

const CODELOAD = "https://codeload.github.com";
const MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 500 * 1024 * 1024;
const MAX_FILES = 20_000;
const DOWNLOAD_TIMEOUT_MS = 5 * 60 * 1000;
const WRITE_CONCURRENCY = 8;
const NAME_TRIES = 100;
const BATCH_FILES = 150;
const BATCH_BYTES = 4 * 1024 * 1024;
const PROGRESS_INTERVAL_MS = 150;

export interface GitHubRepoDownloadStep {
  phase: GitHubRepoDownloadPhase;
  percent: number | null;
  bytes: number;
}

export interface GitHubRepoDownloadControl {
  signal: AbortSignal;
  progress: (step: GitHubRepoDownloadStep) => void;
}

export interface GitHubRepoDownloadDependencies {
  api: GitHubRepoApi;
  agentWorkspace: (agentId: string) => string;
  clone?: typeof gitClone;
  gitReady?: () => Promise<boolean>;
}

class DownloadCancelled extends Error {}

function cancelled(): Error {
  return new DownloadCancelled(sourceText("error.githubRepos.cancelled"));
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

function throttled(progress: (step: GitHubRepoDownloadStep) => void) {
  let last = 0;
  let lastPhase: GitHubRepoDownloadPhase | null = null;
  return (step: GitHubRepoDownloadStep, force = false) => {
    const now = Date.now();
    if (!force && step.phase === lastPhase && now - last < PROGRESS_INTERVAL_MS) return;
    last = now;
    lastPhase = step.phase;
    progress(step);
  };
}

async function readArchive(
  response: Response,
  signal: AbortSignal,
  report: (step: GitHubRepoDownloadStep) => void,
): Promise<Uint8Array> {
  const declared = Number(response.headers.get("content-length"));
  const known = Number.isFinite(declared) && declared > 0 ? declared : null;
  if (known !== null && known > MAX_DOWNLOAD_BYTES) throw tooLarge();
  const reader = response.body?.getReader();
  if (!reader) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > MAX_DOWNLOAD_BYTES) throw tooLarge();
    return bytes;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    if (signal.aborted) {
      await reader.cancel().catch(() => undefined);
      throw cancelled();
    }
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_DOWNLOAD_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge();
    }
    chunks.push(value);
    report({
      phase: "downloading",
      percent: known === null ? null : Math.min(99, Math.floor((total / known) * 100)),
      bytes: total,
    });
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

interface ArchiveListing {
  name: string;
  originalSize: number;
}

function listArchive(bytes: Uint8Array): ArchiveListing[] {
  const listing: ArchiveListing[] = [];
  let expanded = 0;
  try {
    unzipSync(bytes, {
      filter: (file) => {
        expanded += file.originalSize;
        listing.push({ name: file.name, originalSize: file.originalSize });
        if (listing.length > MAX_FILES || expanded > MAX_EXPANDED_BYTES) throw archiveInvalid();
        return false;
      },
    });
  } catch {
    throw archiveInvalid();
  }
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
      if (error) rejectBatch(archiveInvalid());
      else resolveBatch(files);
    });
  });
}

function archiveWrapper(listing: readonly ArchiveListing[]): string | null {
  const files = listing.map((entry) => entry.name.replaceAll("\\", "/")).filter((name) => !name.endsWith("/"));
  if (files.length === 0) return null;
  const roots = new Set(files.map((name) => name.split("/")[0]));
  return roots.size === 1 && files.every((name) => name.includes("/")) ? ([...roots][0] ?? null) : null;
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

function downloadedRef(wrapper: string | null, repo: string, requested: string): string {
  if (requested !== "HEAD" || wrapper === null) return requested;
  const prefix = `${repo}-`;
  return wrapper.startsWith(prefix) && wrapper.length > prefix.length ? wrapper.slice(prefix.length) : requested;
}

interface WriteTally {
  files: number;
  bytes: number;
  skipped: number;
}

async function writeBatch(staging: string, wrapper: string | null, files: Unzipped, tally: WriteTally) {
  const entries = Object.entries(files)
    .map(([raw, data]) => {
      const name = raw.replaceAll("\\", "/");
      return { name: wrapper === null ? name : name.slice(wrapper.length + 1), data };
    })
    .filter((entry) => entry.name !== "" && !entry.name.endsWith("/"));
  let next = 0;
  const worker = async () => {
    while (next < entries.length) {
      const entry = entries[next];
      next += 1;
      if (!entry) continue;
      const target = resolve(staging, entry.name);
      if (isUnsafeArchivePath(entry.name) || refusedOnWindows(entry.name) || !inside(staging, target)) {
        tally.skipped += 1;
        continue;
      }
      try {
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, entry.data);
        tally.files += 1;
        tally.bytes += entry.data.byteLength;
      } catch {
        tally.skipped += 1;
      }
    }
  };
  await Promise.all(Array.from({ length: WRITE_CONCURRENCY }, worker));
}

async function countFiles(root: string): Promise<number> {
  try {
    const entries = await readdir(root, { recursive: true, withFileTypes: true });
    return entries.filter((entry) => {
      if (!entry.isFile()) return false;
      const parent = relative(root, entry.parentPath).split(sep);
      return parent[0] !== ".git";
    }).length;
  } catch {
    return 0;
  }
}

export function githubRepoDownload({
  api,
  agentWorkspace,
  clone = gitClone,
  gitReady = hasGit,
}: GitHubRepoDownloadDependencies) {
  const fetchArchive = Effect.fn("GitHubRepoDownload.fetchArchive")(function* (
    owner: string,
    repo: string,
    ref: string,
    control: GitHubRepoDownloadControl,
    report: (step: GitHubRepoDownloadStep, force?: boolean) => void,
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
    return yield* githubRepoCall(() => readArchive(response, control.signal, report));
  });

  const viaArchive = Effect.fn("GitHubRepoDownload.viaArchive")(function* (
    parts: { owner: string; repo: string },
    ref: string,
    workspace: string,
    folderName: string,
    control: GitHubRepoDownloadControl,
    report: (step: GitHubRepoDownloadStep, force?: boolean) => void,
  ) {
    const bytes = yield* fetchArchive(parts.owner, parts.repo, ref, control, report);
    report({ phase: "extracting", percent: 0, bytes: bytes.byteLength }, true);
    const listing = yield* githubRepoCall(async () => listArchive(bytes));
    const wrapper = archiveWrapper(listing);
    if (listing.every((entry) => entry.name.endsWith("/")))
      return yield* githubRepoFailure(sourceText("error.githubRepos.empty"));
    const staging = join(workspace, `.openbot-download-${randomUUID()}`);
    const tally: WriteTally = { files: 0, bytes: 0, skipped: 0 };
    const written = yield* githubRepoCall(async () => {
      await mkdir(staging, { recursive: true });
      const batches = expansionBatches(listing);
      for (const [index, batch] of batches.entries()) {
        if (control.signal.aborted) throw cancelled();
        await yieldToEventLoop();
        const files = await unzipBatch(bytes, batch);
        await writeBatch(staging, wrapper, files, tally);
        report({
          phase: "extracting",
          percent: Math.min(99, Math.floor(((index + 1) / batches.length) * 100)),
          bytes: tally.bytes,
        });
      }
      if (tally.files === 0) throw new Error(sourceText("error.githubRepos.writeFailed"));
      report({ phase: "finishing", percent: null, bytes: tally.bytes }, true);
      const destination = await freeFolder(workspace, folderName);
      await rename(staging, destination);
      return destination;
    }).pipe(
      Effect.onError(() => Effect.promise(() => rm(staging, { recursive: true, force: true }).catch(() => undefined))),
    );
    const result: GitHubRepoDownloadResult = {
      fullName: `${parts.owner}/${parts.repo}`,
      ref: downloadedRef(wrapper, parts.repo, ref),
      path: written,
      files: tally.files,
      bytes: tally.bytes,
      skipped: tally.skipped,
      method: "archive",
    };
    return result;
  });

  const viaGit = (
    parts: { owner: string; repo: string },
    ref: string,
    workspace: string,
    folderName: string,
    control: GitHubRepoDownloadControl,
    report: (step: GitHubRepoDownloadStep, force?: boolean) => void,
  ): Promise<GitHubRepoDownloadResult> => {
    const staging = join(workspace, `.openbot-clone-${randomUUID()}`);
    return (async () => {
      try {
        await clone({
          url: `https://github.com/${parts.owner}/${parts.repo}.git`,
          target: staging,
          cwd: workspace,
          ref: ref === "HEAD" ? null : ref,
          signal: control.signal,
          onProgress: (step) => report({ ...step, bytes: 0 }),
        });
        report({ phase: "finishing", percent: null, bytes: 0 }, true);
        const destination = await freeFolder(workspace, folderName);
        await rename(staging, destination);
        return {
          fullName: `${parts.owner}/${parts.repo}`,
          ref,
          path: destination,
          files: await countFiles(destination),
          bytes: 0,
          skipped: 0,
          method: "git",
        };
      } catch (error) {
        await rm(staging, { recursive: true, force: true }).catch(() => undefined);
        if (error instanceof GitCloneAborted) throw cancelled();
        throw error;
      }
    })();
  };

  const download = Effect.fn("GitHubRepoDownload.download")(function* (
    input: GitHubRepoDownloadInput,
    control: GitHubRepoDownloadControl,
  ) {
    const parts = splitGitHubFullName(input.fullName);
    if (!parts) return yield* githubRepoFailure(sourceText("error.githubRepos.notFound"));
    const workspace = yield* githubRepoCall(async () => {
      const path = resolve(agentWorkspace(input.agentId));
      await mkdir(path, { recursive: true });
      return path;
    }).pipe(Effect.mapError(() => githubRepoFailure(sourceText("error.githubRepos.agentMissing"))));
    const ref = input.ref ?? "HEAD";
    const folderName = input.folderName ?? parts.repo;
    const report = throttled(control.progress);
    report({ phase: "starting", percent: null, bytes: 0 }, true);
    const git = yield* Effect.promise(() => gitReady().catch(() => false));
    if (git) {
      const cloned = yield* githubRepoCall(() => viaGit(parts, ref, workspace, folderName, control, report)).pipe(
        Effect.map((result): GitHubRepoDownloadResult | null => result),
        Effect.catch((failure) =>
          failure.cause instanceof DownloadCancelled ? Effect.fail(failure) : Effect.succeed(null),
        ),
      );
      if (cloned) return cloned;
      if (control.signal.aborted) return yield* githubRepoFailure(sourceText("error.githubRepos.cancelled"));
      report({ phase: "starting", percent: null, bytes: 0 }, true);
    }
    return yield* viaArchive(parts, ref, workspace, folderName, control, report);
  });

  return { download };
}

export type GitHubRepoDownloadService = ReturnType<typeof githubRepoDownload>;
