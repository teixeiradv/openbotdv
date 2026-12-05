// @vitest-environment node

import { describe, expect, it, vi } from "vitest";
import { AgentTerminals } from "./agent-terminals";

describe("read-only agent terminal access", () => {
  it("returns only existing PTYs without opening a shell", () => {
    const terminals = new AgentTerminals({
      agents: () => [{ id: "agent-1", workspacePath: "C:\\agent" }],
      platform: "win32",
      environment: {},
      sendOutput: vi.fn(),
      sendExit: vi.fn(),
    });
    expect(terminals.list()).toEqual([]);
    expect(terminals.tail("agent-1")).toBeNull();
  });
});
