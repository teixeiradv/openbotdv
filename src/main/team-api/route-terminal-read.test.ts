// @vitest-environment node

import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import {
  TEAM_TERMINAL_READ_CAPABILITY,
  TEAM_TERMINAL_READ_ROUTES,
} from "@openbot/contracts/team-protocol/terminal-read-v1";
import { describe, expect, it, vi } from "vitest";
import type { TeamApiRequestContext } from "./request-context";
import { routeTerminalRead } from "./route-terminal-read";

function context(path: string, role: "owner" | "member", allowed = true) {
  const body = path === TEAM_TERMINAL_READ_ROUTES.tail ? { agentId: "agent-1" } : {};
  const request = new IncomingMessage(new Socket());
  request.method = "POST";
  request.url = path;
  request.push(JSON.stringify(body));
  request.push(null);
  const json = vi.fn(() => "handled" as const);
  const result: TeamApiRequestContext = {
    request,
    response: new ServerResponse(request),
    method: "POST",
    url: new URL(path, "https://host.example"),
    protocol: 10,
    capabilities: new Set(allowed ? [TEAM_TERMINAL_READ_CAPABILITY] : []),
    member: {
      id: "member-1",
      username: "member",
      email: null,
      name: null,
      role,
      createdAt: "2026-12-04",
      disabled: false,
    },
    token: "",
    sessionId: "",
    sessionExpiresAt: "",
    fromChrome: false,
    sentMessage: () => undefined,
    agentLevel: () => "none",
    json,
    empty: () => "handled",
  };
  return { ...result, json };
}

describe("terminal read Team API", () => {
  const terminals = {
    list: vi.fn(() => [{ agentId: "agent-1", title: "Agent", cwd: "~", running: true, updatedAt: 1 }]),
    tail: vi.fn(() => ({
      agentId: "agent-1",
      title: "Agent",
      cwd: "~",
      running: true,
      updatedAt: 1,
      lines: ["safe output"],
    })),
  };

  it("reads an existing bounded terminal without opening it", async () => {
    const read = context(TEAM_TERMINAL_READ_ROUTES.tail, "owner");
    await routeTerminalRead(read, terminals, new Set());
    expect(terminals.tail).toHaveBeenCalledWith("agent-1");
    expect(read.json).toHaveBeenCalledWith(200, { terminal: expect.objectContaining({ lines: ["safe output"] }) });
  });

  it("requires an administrator and the optional capability", async () => {
    await expect(
      routeTerminalRead(context(TEAM_TERMINAL_READ_ROUTES.list, "member"), terminals, new Set()),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      routeTerminalRead(context(TEAM_TERMINAL_READ_ROUTES.list, "owner", false), terminals, new Set()),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("does not expose a hidden agent terminal", async () => {
    const read = context(TEAM_TERMINAL_READ_ROUTES.tail, "owner");
    await routeTerminalRead(read, terminals, new Set(["agent-1"]));
    expect(read.json).toHaveBeenCalledWith(200, { terminal: null });
  });

  it("masks a secret even if a host adapter returns an unredacted line", async () => {
    const read = context(TEAM_TERMINAL_READ_ROUTES.tail, "owner");
    const raw = { ...terminals, tail: () => ({ ...terminals.tail(), lines: ["API_KEY=abc123def456"] }) };
    await routeTerminalRead(read, raw, new Set());
    expect(JSON.stringify(read.json.mock.calls)).not.toContain("abc123def456");
  });
});
