import {
  GITHUB_REPO_LIMITS,
  type GitHubRepoFile,
  type GitHubRepoFileInput,
  splitGitHubFullName,
} from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import { GITHUB_API, type GitHubRepoApi, githubRepoCall, githubRepoFailure } from "./github-repo-api";

const RAW = "https://raw.githubusercontent.com";

function encodedPath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

async function readText(response: Response): Promise<string> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > GITHUB_REPO_LIMITS.fileBytes)
    throw new Error(sourceText("error.githubRepos.fileTooLarge", { limit: GITHUB_REPO_LIMITS.fileBytes / 1024 }));
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > GITHUB_REPO_LIMITS.fileBytes)
    throw new Error(sourceText("error.githubRepos.fileTooLarge", { limit: GITHUB_REPO_LIMITS.fileBytes / 1024 }));
  if (bytes.includes(0)) throw new Error(sourceText("error.githubRepos.notText"));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error(sourceText("error.githubRepos.notText"));
  }
}

export function githubRepoFile(api: GitHubRepoApi) {
  const file = Effect.fn("GitHubRepoFile.file")(function* (input: GitHubRepoFileInput) {
    const parts = splitGitHubFullName(input.fullName);
    if (!parts) return yield* githubRepoFailure(sourceText("error.githubRepos.notFound"));
    const repoPath = `${encodeURIComponent(parts.owner)}/${encodeURIComponent(parts.repo)}`;
    const path = encodedPath(input.path);
    let answer = yield* api.request(`${RAW}/${repoPath}/${encodedPath(input.ref)}/${path}`, {
      accept: "text/plain",
      anonymous: true,
    });
    if (answer.outcome === "missing")
      answer = yield* api.request(
        `${GITHUB_API}/repos/${repoPath}/contents/${path}?ref=${encodeURIComponent(input.ref)}`,
        {
          accept: "application/vnd.github.raw",
        },
      );
    if (answer.outcome === "missing") return yield* githubRepoFailure(sourceText("error.githubRepos.notFound"));
    if (answer.outcome === "rate-limited") {
      const limited: GitHubRepoFile = answer;
      return limited;
    }
    const response = answer.response;
    const text = yield* githubRepoCall(() => readText(response));
    const result: GitHubRepoFile = {
      outcome: "found",
      fullName: input.fullName,
      ref: input.ref,
      path: input.path,
      text,
    };
    return result;
  });

  return { file };
}

export type GitHubRepoFileService = ReturnType<typeof githubRepoFile>;
