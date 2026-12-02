import {
  type GitHubRepoDownloadProgress,
  isGitHubRepoDownloadProgress,
  isGitHubRepoDownloadResult,
  isGitHubRepoFile,
  isGitHubRepoSearchResult,
  isGitHubRepoTree,
} from "@openbot/contracts/ipc";
import { guardedDecoder } from "@openbot/contracts/ipc-decoding";

export const decodeGitHubRepoSearchResult = guardedDecoder(isGitHubRepoSearchResult, "GitHub repository search");
export const decodeGitHubRepoTree = guardedDecoder(isGitHubRepoTree, "GitHub repository tree");
export const decodeGitHubRepoDownloadResult = guardedDecoder(isGitHubRepoDownloadResult, "GitHub repository download");
export const decodeGitHubRepoFile = guardedDecoder(isGitHubRepoFile, "GitHub repository file");
export function decodeGitHubRepoDownloadProgress(value: unknown): GitHubRepoDownloadProgress | null {
  if (!isGitHubRepoDownloadProgress(value)) return null;
  return { operationId: value.operationId, phase: value.phase, percent: value.percent, bytes: value.bytes };
}
