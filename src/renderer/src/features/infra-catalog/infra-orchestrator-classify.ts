import type { GitHubRepoTreeEntry } from "@openbot/contracts/ipc";

type RepoImportKind = "skill" | "agent" | "clone";

export interface RepoAgentFile {
  path: string;
  name: string;
  lead: boolean;
}

export interface RepoClassification {
  kinds: RepoImportKind[];
  skillFiles: string[];
  pluginManifests: string[];
  agentFiles: RepoAgentFile[];
  manifest: string | null;
  sourceFiles: number;
  truncated: boolean;
}

const IGNORED_FOLDERS: ReadonlySet<string> = new Set([
  "tests",
  "test",
  "__tests__",
  "fixtures",
  "examples",
  "example",
  "node_modules",
  "vendor",
  "docs",
]);
const NOT_AGENT_FILES: ReadonlySet<string> = new Set([
  "readme.md",
  "changelog.md",
  "contributing.md",
  "license.md",
  "code_of_conduct.md",
  "security.md",
  "index.md",
  "agents.md",
  "claude.md",
]);
const MANIFESTS: ReadonlySet<string> = new Set(["pyproject.toml", "setup.py", "package.json", "Cargo.toml", "go.mod"]);
const SOURCE_FILE = /\.(py|ts|tsx|js|jsx|mjs|cjs|go|rs)$/u;
const PLUGIN_MANIFEST = /(^|\/)\.claude-plugin\/(plugin|marketplace)\.json$/u;
const AGENT_PATHS = [
  /^\.claude\/agents\/.+\.md$/u,
  /^agents\/.+\.md$/u,
  /^plugins\/[^/]+\/agents\/[^/]+\.md$/u,
  /^\.codex\/agents\/[^/]+\.md$/u,
  /^\.opencode\/agents?\/[^/]+\.md$/u,
  /^categories\/.+\.md$/u,
  /^instructions\/[^/]+\.md$/u,
  /^prompts\/.+\.md$/u,
  /(^|\/)[^/]+\.agent\.md$/u,
  /(^|\/)orchestrator[^/]*\.md$/iu,
  /(^|\/)system_prompt[^/]*\.md$/iu,
];
const LEAD_PATTERN =
  /orchestrat|coordinat|supervis|\bmaster\b|\bteam[ _-]?lead|\btech[ _-]?lead|\blead[ _-]?(agent|engineer|developer|architect)\b|^lead$/iu;
const VENDORED_FOLDERS: ReadonlySet<string> = new Set(["node_modules", "vendor"]);
const MIN_AGENT_FILES = 2;
const MIN_SOURCE_FILES = 31;
const MANIFEST_DEPTH = 2;

function vendored(path: string): boolean {
  return path
    .split("/")
    .slice(0, -1)
    .some((part) => VENDORED_FOLDERS.has(part.toLowerCase()));
}

function ignored(path: string): boolean {
  return path
    .split("/")
    .slice(0, -1)
    .some((part) => IGNORED_FOLDERS.has(part.toLowerCase()));
}

function baseName(path: string): string {
  return path.split("/").at(-1) ?? path;
}

function agentNameFromPath(path: string): string {
  const name = baseName(path)
    .replace(/\.md$/iu, "")
    .replace(/\.agent$/iu, "");
  return name.replace(/[-_]+/gu, " ").trim() || name;
}

export function isLeadAgent(text: string): boolean {
  return LEAD_PATTERN.test(text);
}

function isAgentFile(path: string): boolean {
  if (NOT_AGENT_FILES.has(baseName(path).toLowerCase())) return false;
  return AGENT_PATHS.some((pattern) => pattern.test(path));
}

export function classifyRepoTree(entries: readonly GitHubRepoTreeEntry[], truncated: boolean): RepoClassification {
  const files = entries.filter((entry) => entry.kind === "file" && !ignored(entry.path)).map((entry) => entry.path);
  const skillFiles = files.filter((path) => baseName(path) === "SKILL.md");
  const pluginManifests = files.filter((path) => PLUGIN_MANIFEST.test(path));
  const agentFiles = files.filter(isAgentFile).map((path) => {
    const name = agentNameFromPath(path);
    const folders = path.split("/").slice(0, -1);
    return { path, name, lead: isLeadAgent(name) || folders.some((folder) => LEAD_PATTERN.test(folder)) };
  });
  const manifest =
    files
      .filter((path) => MANIFESTS.has(baseName(path)) && path.split("/").length <= MANIFEST_DEPTH)
      .sort((a, b) => a.split("/").length - b.split("/").length)[0] ?? null;
  const sourceFiles = entries.filter(
    (entry) => entry.kind === "file" && !vendored(entry.path) && SOURCE_FILE.test(entry.path),
  ).length;
  const kinds: RepoImportKind[] = [];
  if (skillFiles.length > 0) kinds.push("skill");
  if (agentFiles.length >= MIN_AGENT_FILES) kinds.push("agent");
  if (manifest !== null && (sourceFiles >= MIN_SOURCE_FILES || (kinds.length === 0 && sourceFiles > 0)))
    kinds.push("clone");
  return { kinds, skillFiles, pluginManifests, agentFiles, manifest, sourceFiles, truncated };
}

interface AgentMarkdown {
  name: string | null;
  description: string | null;
  body: string;
}

function frontMatterValue(lines: readonly string[], key: string): string | null {
  const prefix = `${key}:`;
  const index = lines.findIndex((line) => line.startsWith(prefix));
  const line = index === -1 ? undefined : lines[index];
  if (line === undefined) return null;
  let value = line.slice(prefix.length).trim();
  if (value === "|" || value === ">" || value === "|-" || value === ">-") {
    const block: string[] = [];
    for (const next of lines.slice(index + 1)) {
      if (next.trim() && !/^\s/u.test(next)) break;
      block.push(next.trim());
    }
    value = block.join(" ").trim();
  }
  const quoted = /^(["'])(.*)\1$/su.exec(value);
  const clean = (quoted?.[2] ?? value).replace(/\\n/gu, " ").trim();
  return clean || null;
}

function firstParagraph(body: string): string | null {
  const line = body
    .split("\n")
    .map((candidate) => candidate.trim())
    .find((candidate) => candidate && !candidate.startsWith("#") && !candidate.startsWith("---"));
  return line ?? null;
}

export function parseAgentMarkdown(text: string): AgentMarkdown {
  const normalized = text.replace(/^﻿/u, "").replace(/\r\n?/gu, "\n");
  const match = /^---\n([\s\S]*?)\n---\n?/u.exec(normalized);
  const body = (match ? normalized.slice(match[0].length) : normalized).trim();
  const lines = match?.[1]?.split("\n") ?? [];
  return {
    name: frontMatterValue(lines, "name"),
    description: frontMatterValue(lines, "description") ?? firstParagraph(body),
    body,
  };
}
