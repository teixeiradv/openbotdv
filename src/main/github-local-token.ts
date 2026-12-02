import { execFile } from "node:child_process";

const GH_TIMEOUT_MS = 5_000;
const KEEP_MS = 10 * 60 * 1000;
const TOKEN_PATTERN = /^[A-Za-z0-9_]{20,255}$/u;

function validToken(value: string | undefined): string | null {
  const token = value?.trim() ?? "";
  return TOKEN_PATTERN.test(token) ? token : null;
}

function ghAuthToken(): Promise<string | null> {
  return new Promise((resolveToken) => {
    try {
      execFile(
        "gh",
        ["auth", "token", "--hostname", "github.com"],
        {
          timeout: GH_TIMEOUT_MS,
          windowsHide: true,
          encoding: "utf8",
          env: { ...process.env, GH_PROMPT_DISABLED: "1" },
        },
        (error, stdout) => resolveToken(error ? null : validToken(stdout)),
      );
    } catch {
      resolveToken(null);
    }
  });
}

export function localGitHubToken(
  env: NodeJS.ProcessEnv = process.env,
  readGh: () => Promise<string | null> = ghAuthToken,
  now: () => number = Date.now,
): () => Promise<string | null> {
  let kept: { at: number; token: Promise<string | null> } | null = null;
  return () => {
    const fromEnv = validToken(env.GITHUB_TOKEN) ?? validToken(env.GH_TOKEN);
    if (fromEnv) return Promise.resolve(fromEnv);
    if (kept && now() - kept.at < KEEP_MS) return kept.token;
    const token = readGh();
    kept = { at: now(), token };
    return token;
  };
}
