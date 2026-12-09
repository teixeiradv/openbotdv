import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  AGENT_EXCHANGE_ITEM_TYPE,
  type AgentSummary,
  type ConversationMessage,
  type ConversationSnapshot,
  MCP_SIGN_IN_ITEM_TYPE_PREFIX,
} from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { handleMarkAgentsReadTool, type MarkAgentsReadTarget } from "../src/backend/agent/mark-agents-read-tool";
import { ConversationReadStore, quietThreadCheck } from "../src/backend/conversation-read-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { OpenBotDatabase } from "../src/backend/openbot-database";

const OUT = resolve(import.meta.dirname, "../.openbot-build/agent-unread-quiet-e2e");
const report: { passed: boolean; steps: { name: string; passed: boolean; detail?: unknown }[] } = {
  passed: false,
  steps: [],
};
const root = await mkdtemp(join(tmpdir(), "openbot-agent-unread-quiet-"));
const OWNER = "owner-member";
const LOCAL_READER = "local-user:owner-account";
const OTHER_MEMBER = "member-other";

function agent(id: string, notifications: boolean): AgentSummary {
  return {
    id,
    provider: "codex",
    name: id,
    title: "",
    description: "",
    notifications,
    model: "gpt-5.6-luna",
    reasoningEffort: "medium",
    threadId: `openbot-thread-${id}`,
    workspacePath: join(root, id),
    preview: "",
    updatedAt: "2026-12-01T10:00:00.000Z",
    avatarSeed: id,
    avatarHue: null,
    avatarUrl: null,
  };
}

const at = (second: number) => new Date(Date.UTC(2026, 11, 1, 10, 0, second)).toISOString();

function incoming(id: string, turnId: string, second: number): ConversationMessage {
  return {
    id,
    turnId,
    author: "agent",
    source: "agent",
    senderAgentId: "director",
    text: `Request ${id}`,
    createdAt: at(second),
    status: "completed",
    itemType: AGENT_EXCHANGE_ITEM_TYPE,
    exchange: {
      direction: "incoming",
      messageId: id,
      senderAgentId: "director",
      recipientAgentIds: [],
      replyToMessageId: null,
      deliveries: [],
    },
  };
}

function reply(
  id: string,
  turnId: string,
  second: number,
  extra: Partial<Pick<ConversationMessage, "itemType" | "status">> = {},
): ConversationMessage {
  return {
    id,
    turnId,
    author: "assistant",
    source: "assistant",
    text: `Reply ${id}`,
    createdAt: at(second),
    status: "completed",
    ...extra,
  };
}

function conversation(prefix: string): ConversationMessage[] {
  return [
    {
      id: `${prefix}-owner`,
      turnId: `${prefix}-t1`,
      author: "user",
      source: "user",
      text: "Owner request",
      createdAt: at(1),
      status: "completed",
    },
    reply(`${prefix}-owner-answer`, `${prefix}-t1`, 2),
    incoming(`${prefix}-agent-request`, `${prefix}-t2`, 3),
    reply(`${prefix}-agent-answer`, `${prefix}-t2`, 4),
    incoming(`${prefix}-agent-request-2`, `${prefix}-t3`, 5),
    reply(`${prefix}-question`, `${prefix}-t3`, 6, { itemType: "question_prompt" }),
    reply(`${prefix}-failure`, `${prefix}-t3`, 7, { status: "failed" }),
    reply(`${prefix}-sign-in`, `${prefix}-t3`, 8, { itemType: `${MCP_SIGN_IN_ITEM_TYPE_PREFIX}github` }),
    reply(`${prefix}-agent-answer-2`, `${prefix}-t3`, 9),
  ];
}

function step(name: string, detail?: unknown): void {
  report.steps.push({ name, passed: true, ...(detail === undefined ? {} : { detail }) });
}

const database = new OpenBotDatabase(root);
try {
  await runCauseEffect(database.initialize());
  const agents = [agent("loud", true), agent("quiet", false), agent("other", false)];
  database.replaceAgents("agents-import", agents, "agents.imported");
  const snapshots = new Map<string, ConversationSnapshot>();
  for (const item of agents) {
    if (!item.threadId) throw new Error("The test agent has no thread.");
    const snapshot: ConversationSnapshot = {
      agentId: item.id,
      threadId: item.threadId,
      activeTurnId: null,
      revision: 0,
      messages: conversation(item.id),
    };
    database.persistConversation(snapshot, "turn.completed", { turnId: `${item.id}-t3`, status: "completed" });
    snapshots.set(item.id, snapshot);
  }
  const store = new ConversationReadStore(
    database,
    quietThreadCheck(() => agents),
  );
  const threadOf = (agentId: string) => agents.find((item) => item.id === agentId)?.threadId ?? null;
  const unread = (readerId: string, agentId: string) => store.readStateForThread(readerId, threadOf(agentId));
  for (const readerId of [OWNER, LOCAL_READER, OTHER_MEMBER]) {
    for (const item of agents) store.markUnreadForThread(readerId, item.threadId);
  }

  const loud = unread(OWNER, "loud");
  assert.equal(loud.unreadCount, 6);
  assert.equal(loud.firstUnreadMessageId, "loud-owner-answer");
  step("Agent with notifications counts replies to other agents", loud);

  const quiet = unread(OWNER, "quiet");
  assert.equal(quiet.unreadCount, 4);
  assert.equal(quiet.firstUnreadMessageId, "quiet-owner-answer");
  step(
    "Agent without notifications skips replies to other agents and keeps owner turns, questions, failures and sign-ins",
    quiet,
  );

  const quietSnapshot = snapshots.get("quiet");
  assert.ok(quietSnapshot);
  const snapshotState = store.readState(OTHER_MEMBER, quietSnapshot);
  assert.equal(snapshotState.unreadCount, 4);
  step("Snapshot read state uses the same quiet filter as the database", snapshotState);

  const loudAgentAlone = new ConversationReadStore(
    database,
    quietThreadCheck(() => agents.map((item) => ({ ...item, notifications: true }))),
  );
  assert.equal(loudAgentAlone.readStateForThread(OWNER, threadOf("quiet")).unreadCount, 6);
  step("Turning notifications on counts the replies again");

  const target = (ownerReaderIds: readonly string[]): MarkAgentsReadTarget => ({
    agents,
    ownerReaderIds,
    markAllRead: (agentId, readerId) => Effect.sync(() => store.markAllReadForThread(readerId, threadOf(agentId))),
  });
  const owners = [OWNER, LOCAL_READER];

  const unknown = await Effect.runPromise(handleMarkAgentsReadTool({ agentIds: ["missing"] }, target(owners)));
  assert.equal(unknown.success, false);
  assert.equal(unread(OWNER, "quiet").unreadCount, 4);
  step("Unknown agent id is refused without changes");

  const noOwner = await Effect.runPromise(handleMarkAgentsReadTool({}, target([])));
  assert.equal(noOwner.success, false);
  assert.equal(unread(OWNER, "loud").unreadCount, 6);
  step("Missing owner reader is refused without changes");

  const invalid = await Effect.runPromise(
    handleMarkAgentsReadTool({ agentIds: [] }, target(owners)).pipe(
      Effect.match({ onFailure: () => "failed", onSuccess: (result) => (result.success ? "ok" : "refused") }),
    ),
  );
  assert.notEqual(invalid, "ok");
  step("Empty agentIds list is refused", invalid);

  const some = await Effect.runPromise(handleMarkAgentsReadTool({ agentIds: ["quiet"] }, target(owners)));
  assert.equal(some.success, true);
  for (const readerId of owners) assert.equal(unread(readerId, "quiet").unreadCount, 0);
  assert.equal(unread(OWNER, "loud").unreadCount, 6);
  assert.equal(unread(OWNER, "other").unreadCount, 4);
  assert.equal(unread(OTHER_MEMBER, "quiet").unreadCount, 4);
  step("Named agents are marked read for the owner only", some.contentItems);

  const all = await Effect.runPromise(handleMarkAgentsReadTool({}, target(owners)));
  assert.equal(all.success, true);
  for (const readerId of owners) {
    for (const item of agents) assert.equal(unread(readerId, item.id).unreadCount, 0);
  }
  assert.equal(unread(OTHER_MEMBER, "loud").unreadCount, 6);
  step("Without agentIds all agents are marked read for the owner", all.contentItems);

  const loudSnapshot = snapshots.get("loud");
  assert.ok(loudSnapshot);
  const later: ConversationSnapshot = {
    ...loudSnapshot,
    messages: [...loudSnapshot.messages, reply("loud-later", "loud-t4", 20)],
  };
  database.persistConversation(later, "turn.completed", { turnId: "loud-t4", status: "completed" });
  assert.equal(unread(OWNER, "loud").unreadCount, 1);
  step("A later reply counts as unread again");
  report.passed = true;
} finally {
  database.close();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`Report: ${join(OUT, "report.json")}\n`);
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
}

assert.equal(report.passed, true);
