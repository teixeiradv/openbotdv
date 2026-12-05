import type { AppTextKey } from "@openbot/i18n";
import { Button, Dialog, SwitchField, X } from "@openbot/ui";
import type { AgentProfile } from "@openbot/ui/data";
import { AgentAvatar } from "@openbot/ui/features/agents/AgentAvatar";
import { useText } from "@openbot/ui/text";
import { createMemo, createSignal, For, Show } from "solid-js";
import { setMotionEffect, useMotionEffect } from "../../motion-preference";
import { useTurns } from "../../turns";
import { createAgentActivity } from "./agent-activity";
import {
  type AGENT_HOTEL_SECTORS,
  type AgentHotelSector,
  type AgentHotelStatus,
  agentHotelAvatarPresentation,
  agentHotelSectorHue,
  buildAgentsHotelSnapshot,
  groupAgentHotelRows,
} from "./agents-hotel-model";

const STATUS_KEYS = {
  unavailable: "agent.hotel.unavailable",
  error: "agent.hotel.error",
  queued: "agent.hotel.queued",
  working: "agent.hotel.producing",
  stopped: "agent.hotel.stopped",
} satisfies Record<AgentHotelStatus, AppTextKey>;

const SECTOR_KEYS = {
  directoria: "agent.hotel.sector.directoria",
  technology: "agent.hotel.sector.technology",
  quality: "agent.hotel.sector.quality",
  design: "agent.hotel.sector.design",
  marketing: "agent.hotel.sector.marketing",
  sales: "agent.hotel.sector.sales",
  support: "agent.hotel.sector.support",
  data: "agent.hotel.sector.data",
  finance: "agent.hotel.sector.finance",
} satisfies Record<Exclude<AgentHotelSector, "unclassified">, AppTextKey>;

export function AgentsHotel(props: {
  agents: readonly AgentProfile[];
  rosterReady: boolean;
  onSelectAgent: (id: string) => void;
}) {
  const { t } = useText();
  const { activeTurns, queues, runtimeSnapshotReady, runtimeWorkByAgent } = useTurns();
  const activity = createAgentActivity();
  const [open, setOpen] = createSignal(false);
  const movingFaces = useMotionEffect("movingFaces");
  const snapshot = createMemo(() =>
    buildAgentsHotelSnapshot({
      agents: props.agents,
      rosterReady: props.rosterReady,
      runtimeReady: runtimeSnapshotReady(),
      activeTurns: activity.workingTurns() ?? activeTurns(),
      queues: queues(),
      runtimeWork: runtimeWorkByAgent(),
    }),
  );
  const groups = createMemo(() => groupAgentHotelRows(snapshot().agents));
  const workingNames = createMemo(() =>
    snapshot()
      .agents.filter((row) => row.producing)
      .map((row) => row.agent.name)
      .sort((a, b) => a.localeCompare(b)),
  );
  const count = (key: "producing" | "stopped") => snapshot().counts[key];
  const summaryLabel = () => {
    const current = snapshot();
    if (!current.available) return t("agent.hotel.openUnavailable");
    return t("agent.hotel.open", {
      producing: String(current.counts.producing ?? 0),
      stopped: String(current.counts.stopped ?? 0),
      names: workingNames().join(", ") || t("agent.hotel.none"),
    });
  };
  const sectorLabel = (sector: (typeof AGENT_HOTEL_SECTORS)[number]) =>
    sector === "unclassified" ? t("agent.hotel.unclassified") : t(SECTOR_KEYS[sector]);
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        type="button"
        class="agents-hotel-trigger no-drag"
        onClick={() => setOpen(true)}
        aria-label={summaryLabel()}
        title={summaryLabel()}
      >
        <span
          class="agents-hotel-trigger-dot"
          data-active={snapshot().counts.producing ? "true" : undefined}
          aria-hidden="true"
        />
        <Show when={snapshot().available} fallback={<span>{t("agent.hotel.openUnavailable")}</span>}>
          <span>{t("agent.hotel.activeShort", { count: String(count("producing") ?? 0) })}</span>
          <Show when={workingNames().length > 0}>
            <span class="agents-hotel-trigger-names" title={workingNames().join(", ")}>
              {t("agent.hotel.triggerNames", {
                name: workingNames()[0] ?? "",
                more: workingNames().length > 1 ? ` +${workingNames().length - 1}` : "",
              })}
            </span>
          </Show>
          <span class="agents-hotel-trigger-separator" aria-hidden="true">
            ·
          </span>
          <span>{t("agent.hotel.idleShort", { count: String(count("stopped") ?? 0) })}</span>
          <span class="sr-only">{t("agent.hotel.viewAgents")}</span>
        </Show>
      </Button>
      <Dialog.Root open={open()} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay class="agents-hotel-overlay">
            <Dialog.Content class="agents-hotel-dialog" aria-describedby="agents-hotel-description">
              <header class="agents-hotel-header">
                <div>
                  <Dialog.Title class="agents-hotel-title">{t("agent.hotel.title")}</Dialog.Title>
                  <Dialog.Description id="agents-hotel-description" class="agents-hotel-description">
                    {snapshot().available ? t("agent.hotel.liveDescription") : t("agent.hotel.unavailable")}
                  </Dialog.Description>
                </div>
                <Dialog.CloseButton class="agents-hotel-close" aria-label={t("agent.hotel.close")}>
                  <X aria-hidden="true" />
                </Dialog.CloseButton>
              </header>
              <Show
                when={snapshot().available}
                fallback={<div class="agents-hotel-unavailable">{t("agent.hotel.loading")}</div>}
              >
                <div class="agents-hotel-livebar" role="status" aria-label={summaryLabel()}>
                  <div class="agents-hotel-livebar-counts">
                    <span>{t("agent.hotel.activeNow", { count: String(count("producing") ?? 0) })}</span>
                    <span>{t("agent.hotel.idleCount", { count: String(count("stopped") ?? 0) })}</span>
                  </div>
                  <span class="agents-hotel-livebar-names" title={workingNames().join(", ")}>
                    {t("agent.hotel.activeNames", { names: workingNames().join(", ") || t("agent.hotel.none") })}
                  </span>
                </div>
                <div class="agents-hotel-grid">
                  <For each={groups()}>
                    {(group) => (
                      <section
                        class="agents-hotel-sector"
                        aria-label={`${sectorLabel(group.sector)} · ${group.rows.length}`}
                      >
                        <h3 class="agents-hotel-sector-title">
                          {sectorLabel(group.sector)} <span>{group.rows.length}</span>
                        </h3>
                        <Show when={group.rows.length > 0}>
                          <ul class="agents-hotel-list">
                            <For each={group.rows}>
                              {(row) => {
                                const presentation = agentHotelAvatarPresentation(row.agent.name, row.agent.title);
                                const sectorHue = agentHotelSectorHue(row.sector);
                                return (
                                  <li>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      type="button"
                                      class="agents-hotel-agent no-drag"
                                      data-status={row.status}
                                      aria-label={t("agent.hotel.agentLabel", {
                                        name: row.agent.name,
                                        sector: sectorLabel(row.sector),
                                        status: t(STATUS_KEYS[row.status]),
                                      })}
                                      title={t("agent.hotel.agentLabel", {
                                        name: row.agent.name,
                                        sector: sectorLabel(row.sector),
                                        status: t(STATUS_KEYS[row.status]),
                                      })}
                                      onClick={() => {
                                        props.onSelectAgent(row.agent.id);
                                        setOpen(false);
                                      }}
                                    >
                                      <AgentAvatar
                                        agent={row.agent}
                                        hue={sectorHue ?? row.agent.avatarHue}
                                        color={sectorHue ? null : row.agent.avatarColor}
                                        shape={presentation.shape}
                                        expression={presentation.expression}
                                        motion={movingFaces() ? "hover" : "idle"}
                                        class="agents-hotel-avatar"
                                      />
                                      <span class="agents-hotel-agent-copy">
                                        <span class="agents-hotel-agent-name">{row.agent.name}</span>
                                        <span class="agents-hotel-agent-status">
                                          <i aria-hidden="true" />
                                          {t(STATUS_KEYS[row.status])}
                                          <Show when={row.queuedCount > 0}>
                                            <b>{row.queuedCount}</b>
                                          </Show>
                                        </span>
                                      </span>
                                    </Button>
                                  </li>
                                );
                              }}
                            </For>
                          </ul>
                        </Show>
                      </section>
                    )}
                  </For>
                </div>
                <footer class="agents-hotel-footer">
                  <SwitchField
                    checked={movingFaces()}
                    onChange={(on) => setMotionEffect("movingFaces", on)}
                    label={t("agent.hotel.motionLabel")}
                    description={t("agent.hotel.motionDescription")}
                  />
                </footer>
              </Show>
            </Dialog.Content>
          </Dialog.Overlay>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
