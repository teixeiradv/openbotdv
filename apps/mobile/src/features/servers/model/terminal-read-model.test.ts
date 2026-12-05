import type { TerminalReadDetail } from "@openbot/contracts/ipc";
import { describe, expect, it } from "vitest";
import { detailForRequestedTerminal, terminalDetailQueryKey, terminalListQueryKey } from "./terminal-read-model";

const detail: TerminalReadDetail = {
  agentId: "agent-a",
  title: "Terminal A",
  cwd: "C:/workspace",
  running: true,
  updatedAt: 1_765_000_000_000,
  lines: ["tail"],
};

describe("detailForRequestedTerminal", () => {
  it("returns only a detail that belongs to the selected terminal", () => {
    expect(detailForRequestedTerminal(detail, "agent-a")).toBe(detail);
    expect(detailForRequestedTerminal(detail, "agent-b")).toBeNull();
    expect(detailForRequestedTerminal(null, "agent-a")).toBeNull();
  });
});

describe("terminal read query keys", () => {
  it("keeps terminal data scoped to the signed-in server and terminal", () => {
    const scope = ["https://host.example", "user-a", 1] as const;
    expect(terminalListQueryKey(scope, "server-a")).not.toEqual(terminalListQueryKey(scope, "server-b"));
    expect(terminalDetailQueryKey(scope, "server-a", "agent-a")).not.toEqual(
      terminalDetailQueryKey(scope, "server-a", "agent-b"),
    );
    expect(terminalListQueryKey(scope, "server-a")).not.toEqual(
      terminalListQueryKey(["https://other.example", "user-b", 2], "server-a"),
    );
  });
});
