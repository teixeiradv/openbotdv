// @vitest-environment node

import { LOCAL_SERVER_ID, TERMINAL_INPUT_LIMIT } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { terminalIpcHandlers } from "./terminal-handlers";

const { registrations } = vi.hoisted(() => ({
  registrations: new Map<string, (event: unknown, payload?: unknown) => unknown>(),
}));

vi.mock("electron", () => ({
  ipcMain: {
    handle(channel: string, listener: (event: unknown, payload?: unknown) => unknown) {
      registrations.set(channel, listener);
    },
  },
}));

const MAIN_ID = 1;
const OTHER_ID = 2;

function event(senderId: number, url = "openbot-app://app/index.html") {
  return { senderFrame: { url }, sender: { id: senderId } };
}

function register(mainRendererId: number | null = MAIN_ID) {
  const calls: unknown[][] = [];
  const { terminal } = terminalIpcHandlers({
    terminals: {
      list: () => {
        calls.push(["list"]);
        return [];
      },
      tail: (agentId) => {
        calls.push(["tail", agentId]);
        return null;
      },
      open: (input) =>
        Effect.sync(() => {
          calls.push(["open", input]);
          return { agentId: input.agentId, cwd: "~", data: "", seq: 0, running: true };
        }),
      write: (agentId, data) => {
        calls.push(["write", agentId, data]);
      },
      resize: (agentId, size) => {
        calls.push(["resize", agentId, size.cols, size.rows]);
      },
    },
    remoteServers: {
      supportsCapability: vi.fn().mockReturnValue(false),
      request: vi.fn(),
    },
    mainRendererId: () => mainRendererId,
  });
  for (const [name, bind] of Object.entries(terminal)) bind(`terminal:${name}`);
  const call = (name: string, senderId: number, payload?: unknown, url?: string) => {
    const listener = registrations.get(`terminal:${name}`);
    if (!listener) throw new Error(`No handler for ${name}.`);
    return listener(event(senderId, url), payload);
  };
  return { calls, call };
}

beforeEach(() => registrations.clear());

describe("terminal handlers", () => {
  it("runs a shell only for the main window", () => {
    const { calls, call } = register();
    const open = { agentId: "agent-1", cols: 80, rows: 24 };
    for (const [name, payload] of [
      ["open", open],
      ["write", { agentId: "agent-1", data: "ls\r" }],
      ["resize", open],
    ] as const) {
      expect(() => call(name, OTHER_ID, payload)).toThrow("outside the main window");
    }
    expect(calls).toEqual([]);
  });

  it("exposes bounded read-only endpoints alongside shell control", () => {
    register();
    expect([...registrations.keys()].sort()).toEqual([
      "terminal:list",
      "terminal:open",
      "terminal:resize",
      "terminal:tail",
      "terminal:write",
    ]);
  });

  it("reads without opening or changing a shell", async () => {
    const { calls, call } = register();
    expect(await call("list", MAIN_ID, { serverId: LOCAL_SERVER_ID, payload: null })).toEqual([]);
    expect(await call("tail", MAIN_ID, { serverId: LOCAL_SERVER_ID, payload: "agent-1" })).toBeNull();
    expect(calls).toEqual([["list"], ["tail", "agent-1"]]);
  });

  it("refuses a remote server without the optional read capability", async () => {
    const { calls, call } = register();
    await expect(call("list", MAIN_ID, { serverId: "other-server", payload: null })).rejects.toThrow(/terminal/iu);
    expect(calls).toEqual([]);
  });

  it("refuses every window while the main window is closed", () => {
    const { calls, call } = register(null);
    expect(() => call("write", MAIN_ID, { agentId: "agent-1", data: "ls\r" })).toThrow("outside the main window");
    expect(calls).toEqual([]);
  });

  it("rejects a renderer outside the app", () => {
    const { calls, call } = register();
    expect(() => call("write", MAIN_ID, { agentId: "agent-1", data: "ls\r" }, "https://evil.example/")).toThrow(
      "untrusted renderer",
    );
    expect(calls).toEqual([]);
  });

  it("decodes bounded input and passes only the known fields", async () => {
    const { calls, call } = register();
    expect(() => call("write", MAIN_ID, { agentId: "agent-1", data: "x".repeat(TERMINAL_INPUT_LIMIT + 1) })).toThrow(
      "Invalid terminal write input",
    );
    expect(() => call("open", MAIN_ID, { agentId: "agent-1", cols: 0, rows: 24 })).toThrow(
      "Invalid terminal open input",
    );
    expect(() => call("resize", MAIN_ID, { agentId: "agent-1", cols: 80, rows: 10_000 })).toThrow(
      "Invalid terminal resize input",
    );
    await call("open", MAIN_ID, { agentId: "agent-1", cols: 80, rows: 24, cwd: "/" });
    await call("write", MAIN_ID, { agentId: "agent-1", data: "ls\r" });
    await call("resize", MAIN_ID, { agentId: "agent-1", cols: 100, rows: 30 });
    expect(calls).toEqual([
      ["open", { agentId: "agent-1", cols: 80, rows: 24 }],
      ["write", "agent-1", "ls\r"],
      ["resize", "agent-1", 100, 30],
    ]);
  });
});
