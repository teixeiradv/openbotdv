import {
  type GitHubRepoDownloadInput,
  type GitHubRepoSearchInput,
  type GitHubRepoTreeInput,
  isGitHubRepoDownloadInput,
  isGitHubRepoSearchInput,
  isGitHubRepoTreeInput,
} from "@openbot/contracts/ipc";
import { runCauseEffect } from "../../backend/effect-boundary";
import type { GitHubRepoDownloadService } from "../github-repo-download";
import type { GitHubRepoSearchService } from "../github-repo-search";
import { type IpcGroupHandlers, payloadHandler } from "./define-ipc-group";

export interface GitHubReposIpcDependencies {
  githubRepoSearch: Pick<GitHubRepoSearchService, "search" | "tree">;
  githubRepoDownload: GitHubRepoDownloadService;
}

function parseSearch(value: unknown): GitHubRepoSearchInput {
  if (!isGitHubRepoSearchInput(value)) throw new Error("Invalid GitHub repository search.");
  return value;
}

function parseTree(value: unknown): GitHubRepoTreeInput {
  if (!isGitHubRepoTreeInput(value)) throw new Error("Invalid GitHub repository tree request.");
  return value;
}

function parseDownload(value: unknown): GitHubRepoDownloadInput {
  if (!isGitHubRepoDownloadInput(value)) throw new Error("Invalid GitHub repository download.");
  return value;
}

export function githubReposIpcHandlers({
  githubRepoSearch,
  githubRepoDownload,
}: GitHubReposIpcDependencies): Pick<IpcGroupHandlers, "githubRepos"> {
  return {
    githubRepos: {
      search: payloadHandler(parseSearch, (input) => runCauseEffect(githubRepoSearch.search(input))),
      tree: payloadHandler(parseTree, (input) => runCauseEffect(githubRepoSearch.tree(input))),
      download: payloadHandler(parseDownload, (input) => runCauseEffect(githubRepoDownload.download(input))),
    },
  };
}
