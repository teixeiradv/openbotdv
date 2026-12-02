import { execFile, spawn } from "node:child_process";
import type { GitHubRepoDownloadPhase } from "@openbot/contracts/ipc";

const GIT_CHECK_TIMEOUT_MS = 5_000;
const CLONE_TIMEOUT_MS = 10 * 60 * 1000;
const STDERR_KEEP = 4_000;

export interface GitCloneProgress {
  phase: GitHubRepoDownloadPhase;
  percent: number | null;
}

export class GitCloneAborted extends Error {}

let gitAvailable: Promise<boolean> | null = null;

export function hasGit(): Promise<boolean> {
  gitAvailable ??= new Promise((resolveCheck) => {
    try {
      execFile("git", ["--version"], { timeout: GIT_CHECK_TIMEOUT_MS, windowsHide: true }, (error) =>
        resolveCheck(error === null),
      );
    } catch {
      resolveCheck(false);
    }
  });
  return gitAvailable;
}

const PHASES: readonly { pattern: RegExp; phase: GitHubRepoDownloadPhase }[] = [
  { pattern: /Receiving objects:\s+(\d{1,3})%/u, phase: "downloading" },
  { pattern: /Resolving deltas:\s+(\d{1,3})%/u, phase: "extracting" },
  { pattern: /Updating files:\s+(\d{1,3})%/u, phase: "finishing" },
];

function progressLine(line: string): GitCloneProgress | null {
  for (const { pattern, phase } of PHASES) {
    const match = pattern.exec(line);
    if (match?.[1]) return { phase, percent: Math.min(100, Number(match[1])) };
  }
  return null;
}

export function gitClone(input: {
  url: string;
  target: string;
  cwd: string;
  ref: string | null;
  signal: AbortSignal;
  onProgress: (progress: GitCloneProgress) => void;
}): Promise<void> {
  return new Promise((resolveClone, rejectClone) => {
    if (input.signal.aborted) {
      rejectClone(new GitCloneAborted());
      return;
    }
    const args = [
      "-c",
      "core.longpaths=true",
      "-c",
      "advice.detachedHead=false",
      "clone",
      "--depth=1",
      "--single-branch",
      "--no-tags",
      "--progress",
      ...(input.ref ? [`--branch=${input.ref}`] : []),
      "--",
      input.url,
      input.target,
    ];
    const child = spawn("git", args, {
      cwd: input.cwd,
      windowsHide: true,
      stdio: ["ignore", "ignore", "pipe"],
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: "0",
        GIT_LFS_SKIP_SMUDGE: "1",
        GCM_INTERACTIVE: "never",
        GIT_ASKPASS: "",
        SSH_ASKPASS: "",
      },
    });
    let stderr = "";
    let pending = "";
    let timedOut = false;
    const stop = () => {
      child.kill();
    };
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, CLONE_TIMEOUT_MS);
    input.signal.addEventListener("abort", stop, { once: true });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-STDERR_KEEP);
      const lines = (pending + chunk).split(/[\r\n]/u);
      pending = lines.pop() ?? "";
      for (const line of lines) {
        const progress = progressLine(line);
        if (progress) input.onProgress(progress);
      }
    });
    const finish = (error: Error | null) => {
      clearTimeout(timer);
      input.signal.removeEventListener("abort", stop);
      if (error) rejectClone(error);
      else resolveClone();
    };
    child.once("error", (error) => finish(error));
    child.once("close", (code) => {
      if (input.signal.aborted) finish(new GitCloneAborted());
      else if (timedOut) finish(new Error("git clone timed out"));
      else if (code === 0) finish(null);
      else
        finish(
          new Error(
            stderr
              .trim()
              .split(/[\r\n]+/u)
              .at(-1) ?? `git clone exited with ${code}`,
          ),
        );
    });
  });
}
