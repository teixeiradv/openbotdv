import type { QueueSnapshot } from "@openbot/contracts/ipc";
import type { AgentProfile } from "@openbot/ui/data";
import { describe, expect, it } from "vitest";
import {
  type AgentHotelRow,
  type AgentsHotelInput,
  buildAgentsHotelSnapshot,
  groupAgentHotelRows,
  inferAgentHotelSector,
} from "./agents-hotel-model";

const agent = (
  id: string,
): Pick<AgentProfile, "id" | "name" | "title" | "avatarSeed" | "avatarHue" | "avatarUrl" | "avatarColor"> => ({
  id,
  name: `Agent ${id}`,
  title: "",
  avatarSeed: id,
  avatarHue: null,
  avatarUrl: null,
  avatarColor: null,
});

function queue(agentId: string, statuses: Array<"queued" | "starting" | "running" | "failed">): QueueSnapshot {
  return {
    agentId,
    deliveries: statuses.map((status, index) => ({
      id: `${agentId}-${index}`,
      messageId: `${agentId}-message-${index}`,
      recipientAgentId: agentId,
      sender: { kind: "user" },
      text: "private queued content",
      attachments: [],
      replyToMessageId: null,
      status,
      position: status === "queued" ? index + 1 : null,
      turnId: status === "failed" ? `${agentId}-failed-turn` : null,
      error: status === "failed" ? "private error details" : null,
      createdAt: "2026-12-04T00:00:00.000Z",
    })),
  };
}

function input(overrides: Partial<AgentsHotelInput> = {}): AgentsHotelInput {
  return {
    agents: [agent("active"), agent("idle"), agent("queued"), agent("failed")],
    rosterReady: true,
    runtimeReady: true,
    queueSnapshotReadyByAgent: { active: true, idle: true, queued: true, failed: true },
    activeTurns: { active: "turn-1" },
    queues: { queued: queue("queued", ["queued"]), failed: queue("failed", ["failed"]) },
    runtimeWork: {
      failed: { starting: false, running: false, failed: true },
    },
    ...overrides,
  };
}

describe("buildAgentsHotelSnapshot", () => {
  it("does not call agents stopped before the roster and runtime snapshot load", () => {
    const result = buildAgentsHotelSnapshot(input({ runtimeReady: false }));

    expect(result.available).toBe(false);
    expect(result.counts).toEqual({ producing: null, queued: null, stopped: null, errors: null });
    expect(result.agents.every((row) => row.status === "unavailable")).toBe(true);
  });

  it("uses live turns, queue deliveries, and current failed runtime work", () => {
    const result = buildAgentsHotelSnapshot(input());

    expect(result.available).toBe(true);
    expect(result.counts).toEqual({ producing: 1, queued: 1, stopped: 1, errors: 1 });
    expect(result.agents.map((row) => [row.agent.id, row.status])).toEqual([
      ["active", "working"],
      ["idle", "stopped"],
      ["queued", "queued"],
      ["failed", "error"],
    ]);
  });

  it("groups agents with an empty title by their name", () => {
    const named = { ...agent("backend"), name: "Desenvolvedor Backend", title: "" };
    const result = buildAgentsHotelSnapshot(
      input({
        agents: [named],
        queueSnapshotReadyByAgent: { backend: true },
        activeTurns: {},
        queues: {},
        runtimeWork: {},
      }),
    );

    expect(result.agents[0]?.sector).toBe("technology");
  });

  it("keeps the queued label ahead of working without removing the producer from the active count", () => {
    const result = buildAgentsHotelSnapshot(
      input({
        activeTurns: { active: "turn-1", queued: "turn-2" },
        runtimeWork: {},
      }),
    );

    expect(result.counts.producing).toBe(2);
    expect(result.agents.find((row) => row.agent.id === "queued")?.status).toBe("queued");
  });

  it("does not count a failed runtime work item as producing even if a turn snapshot lingers", () => {
    const result = buildAgentsHotelSnapshot(
      input({
        activeTurns: { active: "turn-1", failed: "turn-stale" },
        queues: {},
      }),
    );

    expect(result.counts.producing).toBe(1);
    expect(result.agents.find((row) => row.agent.id === "failed")?.producing).toBe(false);
    expect(result.agents.find((row) => row.agent.id === "failed")?.status).toBe("error");
  });

  it("does not expose queued message text or runtime error text", () => {
    const result = buildAgentsHotelSnapshot(input());

    expect(JSON.stringify(result)).not.toContain("private queued content");
    expect(JSON.stringify(result)).not.toContain("private error details");
  });

  it("infers a sector only from clear title terms and keeps unknown titles unclassified", () => {
    expect(inferAgentHotelSector("Desenvolvedor Backend")).toBe("technology");
    expect(inferAgentHotelSector("Diretor de Vendas")).toBe("sales");
    expect(inferAgentHotelSector("Analista")).toBe("unclassified");
    expect(inferAgentHotelSector("Agente generalista")).toBe("unclassified");
  });

  it("orders all fixed sectors and places leadership before executors", () => {
    const rows: AgentHotelRow[] = [
      {
        agent: { ...agent("dev"), name: "Zed", title: "Desenvolvedor" },
        sector: "technology",
        status: "stopped",
        producing: false,
        queuedCount: 0,
      },
      {
        agent: { ...agent("director"), name: "Ana", title: "Diretora de Tecnologia" },
        sector: "technology",
        status: "stopped",
        producing: false,
        queuedCount: 0,
      },
      {
        agent: { ...agent("master"), name: "Mestre", title: "" },
        sector: "directoria",
        status: "stopped",
        producing: false,
        queuedCount: 0,
      },
    ];

    const groups = groupAgentHotelRows(rows);

    expect(groups.map((group) => group.sector)).toEqual([
      "directoria",
      "technology",
      "quality",
      "design",
      "marketing",
      "sales",
      "support",
      "data",
      "finance",
      "unclassified",
    ]);
    expect(groups.find((group) => group.sector === "technology")?.rows.map((row) => row.agent.name)).toEqual([
      "Ana",
      "Zed",
    ]);
    expect(groups.find((group) => group.sector === "quality")?.rows).toEqual([]);
  });

  it("preserves the saved avatar identity in grouped rows", () => {
    const saved = { ...agent("mestre"), name: "Mestre", title: "CEO", avatarSeed: "saved-seed", avatarHue: 0 as const };
    const result = buildAgentsHotelSnapshot(
      input({
        agents: [saved],
        queueSnapshotReadyByAgent: { mestre: true },
        activeTurns: {},
        queues: {},
        runtimeWork: {},
      }),
    );

    expect(result.agents[0]?.agent).toEqual(saved);
  });
});
