import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Effect } from "effect";
import { handleSidebarTool } from "../src/backend/agent/sidebar-tools";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { SidebarLayoutStore } from "../src/backend/sidebar-layout-store";

const OUT = resolve(import.meta.dirname, "../.openbot-build/sidebar-agent-order-e2e");
const report: { passed: boolean; steps: { name: string; passed: boolean }[] } = { passed: false, steps: [] };
const root = await mkdtemp(join(tmpdir(), "openbot-sidebar-agent-order-"));
const path = join(root, "sidebar-layout.json");
const store = new SidebarLayoutStore(path);
const agentIds = new Set(["leader", "member-a", "member-b"]);

try {
  await runCauseEffect(store.initialize());
  await runCauseEffect(store.mutate({ type: "create", name: "Diretoria" }, agentIds));
  const sectionId = store.getSnapshot().sections[0]?.id;
  assert.ok(sectionId);
  for (const agentId of agentIds) {
    await runCauseEffect(store.mutate({ type: "assign", agentId, sectionId }, agentIds));
  }
  report.steps.push({ name: "Create and assign a section", passed: true });

  const result = await Effect.runPromise(
    handleSidebarTool(
      "assign_agent_section",
      { agentId: "member-b", sectionId, position: 0 },
      store,
      () => agentIds,
      () => new Set(),
    ),
  );
  assert.ok(result);
  assert.equal(store.getSnapshot().agentOrder[0], "member-b");
  report.steps.push({ name: "Tool places an agent at position zero", passed: true });

  const unchangedLayout = store.getSnapshot();
  const invalidAssignments: { name: string; args: unknown }[] = [
    { name: "Unknown agent", args: { agentId: "missing-agent", sectionId, position: 0 } },
    { name: "Unknown section", args: { agentId: "member-a", sectionId: "missing-section", position: 0 } },
    { name: "Negative position", args: { agentId: "member-a", sectionId, position: -1 } },
    { name: "Fractional position", args: { agentId: "member-a", sectionId, position: 0.5 } },
    { name: "Position above maximum", args: { agentId: "member-a", sectionId, position: 100_001 } },
    { name: "Position above folder member count", args: { agentId: "member-a", sectionId, position: 3 } },
  ];
  for (const invalid of invalidAssignments) {
    const exit = await Effect.runPromiseExit(
      handleSidebarTool(
        "assign_agent_section",
        invalid.args,
        store,
        () => agentIds,
        () => new Set(),
      ),
    );
    assert.ok(exit._tag === "Failure" || exit.value?.success === false, `${invalid.name} must fail`);
    assert.deepEqual(store.getSnapshot(), unchangedLayout, `${invalid.name} must not mutate the layout`);
    report.steps.push({ name: `${invalid.name} is rejected without layout changes`, passed: true });
  }

  const reloaded = new SidebarLayoutStore(path);
  await runCauseEffect(reloaded.initialize());
  assert.deepEqual(reloaded.getSnapshot().agentOrder, store.getSnapshot().agentOrder);
  report.steps.push({ name: "Order persists after store reload", passed: true });
  report.passed = true;
} finally {
  await rm(root, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`Report: ${join(OUT, "report.json")}\n`);
}

assert.equal(report.passed, true);
