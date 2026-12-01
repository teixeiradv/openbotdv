import { sourceText } from "@openbot/i18n/source";
import { Effect, Schema } from "effect";
import { causeHelpers } from "../backend/effect-boundary";
import { GITHUB_REQUEST_TIMEOUT_MS, type GitHubFetch } from "./github-device-flow";

export const GITHUB_API = "https://api.github.com";

export class GitHubRepoFailure extends Schema.TaggedError<GitHubRepoFailure>()("GitHubRepoFailure", {
  cause: Schema.Defect(),
}) {}

export const { io: githubRepoCall } = causeHelpers(GitHubRepoFailure);

export function githubRepoFailure(message: string): GitHubRepoFailure {
  return new GitHubRepoFailure({ cause: new Error(message) });
}

export interface GitHubRepoApiDependencies {
  fetch: GitHubFetch;
  token: () => Effect.Effect<string | null, unknown>;
}

interface GitHubRateLimit {
  outcome: "rate-limited";
  resetAt: string | null;
  authenticated: boolean;
}

type GitHubApiAnswer =
  | { outcome: "found"; response: Response; authenticated: boolean }
  | { outcome: "missing" }
  | GitHubRateLimit;

function resetTime(response: Response): string | null {
  const reset = Number(response.headers.get("x-ratelimit-reset"));
  if (Number.isFinite(reset) && reset > 0) return new Date(reset * 1000).toISOString();
  const retryAfter = Number(response.headers.get("retry-after"));
  if (Number.isFinite(retryAfter) && retryAfter > 0) return new Date(Date.now() + retryAfter * 1000).toISOString();
  return null;
}

function isRateLimited(response: Response): boolean {
  if (response.status === 429) return true;
  if (response.status !== 403) return false;
  return response.headers.get("x-ratelimit-remaining") === "0" || response.headers.get("retry-after") !== null;
}

export function githubRepoApi({ fetch, token }: GitHubRepoApiDependencies) {
  const userToken = () => token().pipe(Effect.orElseSucceed(() => null));

  const send = (url: string, accept: string, auth: string | null, timeoutMs: number) =>
    githubRepoCall((signal) =>
      fetch(url, {
        headers: {
          Accept: accept,
          "User-Agent": "OpenBot",
          "X-GitHub-Api-Version": "2022-11-28",
          ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
        },
        redirect: "follow",
        signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
      }),
    ).pipe(Effect.mapError(() => githubRepoFailure(sourceText("error.githubRepos.unavailable"))));

  const request = Effect.fn("GitHubRepoApi.request")(function* (
    url: string,
    options: { accept?: string; timeoutMs?: number; anonymous?: boolean } = {},
  ) {
    const accept = options.accept ?? "application/vnd.github+json";
    const timeoutMs = options.timeoutMs ?? GITHUB_REQUEST_TIMEOUT_MS;
    const auth = options.anonymous === true ? null : yield* userToken();
    let authenticated = auth !== null;
    let response = yield* send(url, accept, auth, timeoutMs);
    if (response.status === 401 && auth !== null) {
      authenticated = false;
      response = yield* send(url, accept, null, timeoutMs);
    }
    if (isRateLimited(response)) {
      const limit: GitHubRateLimit = { outcome: "rate-limited", resetAt: resetTime(response), authenticated };
      return limit;
    }
    if (response.status === 404 || response.status === 451) {
      const missing: GitHubApiAnswer = { outcome: "missing" };
      return missing;
    }
    if (!response.ok) return yield* githubRepoFailure(sourceText("error.githubRepos.unavailable"));
    const found: GitHubApiAnswer = { outcome: "found", response, authenticated };
    return found;
  });

  const json = (response: Response) =>
    githubRepoCall(() => response.json()).pipe(
      Effect.mapError(() => githubRepoFailure(sourceText("error.githubRepos.unavailable"))),
    );

  return { request, json };
}

export type GitHubRepoApi = ReturnType<typeof githubRepoApi>;
