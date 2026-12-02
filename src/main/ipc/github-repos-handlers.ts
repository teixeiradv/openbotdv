import {
  type GitHubRepoDownloadCancelInput,
  type GitHubRepoDownloadInput,
  type GitHubRepoFileInput,
  type GitHubRepoSearchInput,
  type GitHubRepoTreeInput,
  IPC_ENDPOINTS,
  isGitHubRepoDownloadCancelInput,
  isGitHubRepoDownloadInput,
  isGitHubRepoFileInput,
  isGitHubRepoSearchInput,
  isGitHubRepoTreeInput,
} from "@openbot/contracts/ipc";
import { BrowserWindow } from "electron";
import { runCauseEffect } from "../../backend/effect-boundary";
import type { GitHubRepoDownloadService } from "../github-repo-download";
import type { GitHubRepoFileService } from "../github-repo-file";
import type { GitHubRepoSearchService } from "../github-repo-search";
import { sendToRenderer } from "../renderer-ipc";
import { eventPayloadHandler, type IpcGroupHandlers, payloadHandler } from "./define-ipc-group";

export interface GitHubReposIpcDependencies {
  githubRepoSearch: Pick<GitHubRepoSearchService, "search" | "tree">;
  githubRepoDownload: GitHubRepoDownloadService;
  githubRepoFile: GitHubRepoFileService;
}

function parseSearch(value: unknown): GitHubRepoSearchInput {
  if (!isGitHubRepoSearchInput(value)) throw new Error("Invalid GitHub repository search.");
  return value;
}

function parseTree(value: unknown): GitHubRepoTreeInput {
  if (!isGitHubRepoTreeInput(value)) throw new Error("Invalid GitHub repository tree request.");
  return value;
}

function parseFile(value: unknown): GitHubRepoFileInput {
  if (!isGitHubRepoFileInput(value)) throw new Error("Invalid GitHub repository file request.");
  return value;
}

function parseDownload(value: unknown): GitHubRepoDownloadInput {
  if (!isGitHubRepoDownloadInput(value)) throw new Error("Invalid GitHub repository download.");
  return value;
}

function parseCancel(value: unknown): GitHubRepoDownloadCancelInput {
  if (!isGitHubRepoDownloadCancelInput(value)) throw new Error("Invalid GitHub repository download cancel.");
  return value;
}

export function githubReposIpcHandlers({
  githubRepoSearch,
  githubRepoDownload,
  githubRepoFile,
}: GitHubReposIpcDependencies): Pick<IpcGroupHandlers, "githubRepos"> {
  const running = new Map<string, AbortController>();
  return {
    githubRepos: {
      search: payloadHandler(parseSearch, (input) => runCauseEffect(githubRepoSearch.search(input))),
      tree: payloadHandler(parseTree, (input) => runCauseEffect(githubRepoSearch.tree(input))),
      download: eventPayloadHandler(parseDownload, async (event, input) => {
        const operationId = input.operationId;
        const controller = new AbortController();
        if (operationId !== undefined) {
          running.get(operationId)?.abort();
          running.set(operationId, controller);
        }
        const window = BrowserWindow.fromWebContents(event.sender);
        try {
          return await runCauseEffect(
            githubRepoDownload.download(input, {
              signal: controller.signal,
              progress: (step) => {
                if (operationId !== undefined)
                  sendToRenderer(window, IPC_ENDPOINTS.githubRepos.downloadProgress, { operationId, ...step });
              },
            }),
          );
        } finally {
          if (operationId !== undefined && running.get(operationId) === controller) running.delete(operationId);
        }
      }),
      cancelDownload: payloadHandler(parseCancel, (input) => {
        running.get(input.operationId)?.abort();
      }),
      file: payloadHandler(parseFile, (input) => runCauseEffect(githubRepoFile.file(input))),
    },
  };
}
