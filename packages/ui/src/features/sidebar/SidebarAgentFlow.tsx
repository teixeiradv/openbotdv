import { coordinatorText } from "@openbot/contracts/coordinator-text";
import type { ChannelSummary } from "@openbot/contracts/ipc";
import { ContextMenu } from "@openbot/ui";
import { createEffect, createMemo, createSignal, For, Match, Show, Switch } from "solid-js";
import type { AgentProfile } from "../../data";
import { useText } from "../../text";
import { AgentAvatar } from "../agents/AgentAvatar";
import { ChannelAvatar } from "../channels/ChannelAvatar";
import { SidebarAgentContextMenu } from "./SidebarAgentContextMenu";
import { SidebarAgentIndicator } from "./SidebarAgentIndicator";
import { SidebarChannelContextMenu } from "./SidebarChannelContextMenu";
import { SidebarNameTooltip } from "./SidebarNameTooltip";
import { sidebarUnreadBadge } from "./sidebar-agent-states";
import { sidebarAgentStateLabel } from "./sidebar-filtering";
import {
  type SidebarFlowNode,
  sidebarFlowEdgePath,
  sidebarFlowLayout,
  sidebarFlowNeighbor,
} from "./sidebar-flow-layout";
import { useSidebarScope } from "./sidebar-scope";
import type { SidebarAgentState, SidebarChatItem } from "./sidebar-types";

type SidebarFlowActivity = "working" | "waiting" | "failed" | "limited" | "idle";

function flowDirection(key: string): "left" | "right" | "up" | "down" | undefined {
  if (key === "ArrowLeft") return "left";
  if (key === "ArrowRight") return "right";
  if (key === "ArrowUp") return "up";
  if (key === "ArrowDown") return "down";
  return undefined;
}

function stateActivity(state: SidebarAgentState | undefined, mood: string | undefined): SidebarFlowActivity {
  if (state?.kind === "waiting" || mood === "waiting") return "waiting";
  if (mood === "failed" || (state?.kind === "routine" && state.phase === "failed")) return "failed";
  if (state?.kind === "working" || mood === "working" || (state?.kind === "routine" && state.phase === "running"))
    return "working";
  if (state?.kind === "limited") return "limited";
  return "idle";
}

export function SidebarAgentFlow(flowProps: { chats: SidebarChatItem[]; led: boolean; waiting?: boolean }) {
  const { props } = useSidebarScope();
  const [element, setElement] = createSignal<HTMLElement>();
  const [width, setWidth] = createSignal(0);
  createEffect(element, (flow) => {
    if (!flow) return;
    setWidth(Math.round(flow.clientWidth));
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) setWidth(Math.round(entry.contentRect.width));
    });
    observer.observe(flow);
    return () => {
      observer.disconnect();
    };
  });
  const layout = createMemo(() => sidebarFlowLayout(flowProps.chats.length, width(), flowProps.led));
  const activity = (chat: SidebarChatItem): SidebarFlowActivity => {
    if (chat.kind === "agent") return stateActivity(props.agentStates[chat.id], props.agentMoods[chat.id]);
    const wait = props.channelWaits?.[chat.id];
    if (wait) return "waiting";
    return chat.channel.activeTasks > 0 ? "working" : "idle";
  };
  const edges = createMemo(() =>
    layout().nodes.flatMap((node, index) => {
      const parent = node.parent === null ? undefined : layout().nodes[node.parent];
      const chat = flowProps.chats[index];
      return parent && chat ? [{ id: chat.id, path: sidebarFlowEdgePath(parent, node), activity: activity(chat) }] : [];
    }),
  );
  const moveFocus = (event: KeyboardEvent) => {
    const direction = flowDirection(event.key);
    if (!direction || event.altKey || event.metaKey || event.ctrlKey) return;
    const flow = element();
    const target = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("[data-flow-index]") : null;
    if (!flow || !target) return;
    const next = sidebarFlowNeighbor(layout().nodes, Number(target.dataset.flowIndex), direction);
    if (next === undefined) return;
    event.preventDefault();
    flow.querySelector<HTMLElement>(`[data-flow-index="${next}"]`)?.focus();
  };
  return (
    <div
      ref={setElement}
      class="sidebar-flow"
      style={{ height: `${layout().height}px` }}
      data-led={flowProps.led && flowProps.chats.length > 1 ? "" : undefined}
    >
      <Show when={width() > 0}>
        <svg
          class="sidebar-flow-edges"
          width={width()}
          height={layout().height}
          viewBox={`0 0 ${width()} ${layout().height}`}
          aria-hidden="true"
        >
          <For each={edges()}>
            {(edge) => <path class={["sidebar-flow-edge", `sidebar-flow-edge-${edge.activity}`]} d={edge.path} />}
          </For>
        </svg>
        <For each={flowProps.chats}>
          {(chat, index) => (
            <SidebarFlowItem
              chat={chat}
              index={index()}
              node={layout().nodes[index()]}
              cellWidth={layout().cellWidth}
              lead={flowProps.led && flowProps.chats.length > 1 && index() === 0}
              activity={activity(chat)}
              waiting={flowProps.waiting === true}
              onNavigate={moveFocus}
            />
          )}
        </For>
      </Show>
    </div>
  );
}

function SidebarFlowItem(itemProps: {
  chat: SidebarChatItem;
  index: number;
  node: SidebarFlowNode | undefined;
  cellWidth: number;
  lead: boolean;
  activity: SidebarFlowActivity;
  waiting: boolean;
  onNavigate: (event: KeyboardEvent) => void;
}) {
  const { draggedChatId, props } = useSidebarScope();
  return (
    <div
      class={[
        "sidebar-flow-item",
        `sidebar-flow-item-${itemProps.activity}`,
        {
          "sidebar-flow-item-lead": itemProps.lead,
          "sidebar-flow-item-dragging": draggedChatId() === itemProps.chat.id,
        },
      ]}
      style={{
        width: `${itemProps.cellWidth}px`,
        transform: `translate(${(itemProps.node?.x ?? 0) - itemProps.cellWidth / 2}px, ${itemProps.node?.y ?? 0}px)`,
      }}
    >
      <Switch>
        <Match when={itemProps.chat.kind === "agent" ? itemProps.chat.agent : undefined}>
          {(agent) => (
            <SidebarFlowAgentNode
              agent={agent()}
              index={itemProps.index}
              waiting={itemProps.waiting}
              onNavigate={itemProps.onNavigate}
            />
          )}
        </Match>
        <Match when={itemProps.chat.kind === "channel" ? itemProps.chat.channel : undefined}>
          {(channel) => (
            <SidebarFlowChannelNode
              channel={channel()}
              agents={props.agents}
              index={itemProps.index}
              waiting={itemProps.waiting}
              onNavigate={itemProps.onNavigate}
            />
          )}
        </Match>
      </Switch>
    </div>
  );
}

function createFlowDrag(chatId: () => string, waiting: () => boolean) {
  const { chatsDraggable, endChatDragging, startChatDragging } = useSidebarScope();
  return {
    get draggable() {
      return chatsDraggable() && !waiting() ? "true" : "false";
    },
    onDragStart: (event: DragEvent & { currentTarget: HTMLElement }) => startChatDragging(event, chatId()),
    onDragEnd: endChatDragging,
  } as const;
}

function SidebarFlowAgentNode(nodeProps: {
  agent: AgentProfile;
  index: number;
  waiting: boolean;
  onNavigate: (event: KeyboardEvent) => void;
}) {
  const { props, sidebarClickIsSuppressed, userHiddenSince } = useSidebarScope();
  const drag = createFlowDrag(
    () => nodeProps.agent.id,
    () => nodeProps.waiting,
  );
  const { t, format } = useText();
  const [menuOpen, setMenuOpen] = createSignal(false);
  const state = () => props.agentStates[nodeProps.agent.id];
  const active = () => props.activeAgentId === nodeProps.agent.id;
  const title = () => nodeProps.agent.title.trim();
  const stateLabel = () => {
    const current = state();
    return current ? sidebarAgentStateLabel(current, t, format) : "";
  };
  return (
    <SidebarNameTooltip
      name={nodeProps.agent.name}
      title={title()}
      preview={nodeProps.agent.preview}
      detail={stateLabel()}
      menuOpen={menuOpen()}
      always
    >
      <ContextMenu.Root modal={false} onOpenChange={setMenuOpen}>
        <ContextMenu.Trigger
          as="button"
          type="button"
          class={["sidebar-flow-node", { "sidebar-flow-node-active": active() }]}
          aria-label={`${nodeProps.agent.name}${title() ? `, ${title()}` : ""}${stateLabel() ? `. ${stateLabel()}` : ""}`}
          aria-pressed={active() ? "true" : "false"}
          data-flow-index={nodeProps.index}
          data-cuelume-navigate=""
          draggable={drag.draggable}
          onDragStart={drag.onDragStart}
          onDragEnd={drag.onDragEnd}
          onKeyDown={nodeProps.onNavigate}
          onClick={(event: MouseEvent) => {
            if (!sidebarClickIsSuppressed(event)) props.onSelectAgent(nodeProps.agent.id);
          }}
        >
          <span class="sidebar-flow-plate">
            <span class="agent-row-avatar sidebar-flow-avatar">
              <AgentAvatar
                agent={nodeProps.agent}
                motion="idle"
                mood={props.agentMoods[nodeProps.agent.id] ?? "idle"}
                workingFaces
              />
              <SidebarAgentIndicator state={state} />
            </span>
          </span>
          <strong class="sidebar-flow-name" dir="auto">
            {nodeProps.agent.name}
          </strong>
        </ContextMenu.Trigger>
        <SidebarAgentContextMenu
          agent={nodeProps.agent}
          pinned={false}
          userHidden={userHiddenSince(nodeProps.agent.id) !== undefined}
        />
      </ContextMenu.Root>
    </SidebarNameTooltip>
  );
}

function SidebarFlowChannelNode(nodeProps: {
  channel: ChannelSummary;
  agents: AgentProfile[];
  index: number;
  waiting: boolean;
  onNavigate: (event: KeyboardEvent) => void;
}) {
  const { props, sidebarClickIsSuppressed } = useSidebarScope();
  const drag = createFlowDrag(
    () => nodeProps.channel.id,
    () => nodeProps.waiting,
  );
  const { t, format, sourceText } = useText();
  const [menuOpen, setMenuOpen] = createSignal(false);
  const active = () => props.activeChannelId === nodeProps.channel.id;
  const wait = () => props.channelWaits?.[nodeProps.channel.id];
  const badge = createMemo(() => sidebarUnreadBadge(nodeProps.channel.unreadCount, wait()));
  const stateLabel = () => {
    const current = wait();
    return current ? sidebarAgentStateLabel(current, t, format) : "";
  };
  const preview = () => {
    const message = nodeProps.channel.lastMessage;
    return message ? coordinatorText(message.author, message.text, sourceText) : t("sidebar.channel.noMessages");
  };
  return (
    <SidebarNameTooltip
      name={nodeProps.channel.name}
      title={nodeProps.channel.title}
      preview={preview()}
      detail={stateLabel()}
      menuOpen={menuOpen()}
      always
    >
      <ContextMenu.Root modal={false} onOpenChange={setMenuOpen}>
        <ContextMenu.Trigger
          as="button"
          type="button"
          class={["sidebar-flow-node", { "sidebar-flow-node-active": active() }]}
          aria-label={`${nodeProps.channel.name}${stateLabel() ? `. ${stateLabel()}` : ""}`}
          aria-pressed={active() ? "true" : "false"}
          data-flow-index={nodeProps.index}
          data-cuelume-navigate=""
          draggable={drag.draggable}
          onDragStart={drag.onDragStart}
          onDragEnd={drag.onDragEnd}
          onKeyDown={nodeProps.onNavigate}
          onClick={(event: MouseEvent) => {
            if (!sidebarClickIsSuppressed(event)) props.onSelectChannel?.(nodeProps.channel.id);
          }}
        >
          <span class="sidebar-flow-plate">
            <span class="agent-row-avatar sidebar-flow-avatar">
              <ChannelAvatar
                members={nodeProps.channel.members}
                agents={nodeProps.agents}
                layout="cluster"
                icon={nodeProps.channel.icon}
                imageUrl={nodeProps.channel.imageUrl}
              />
              <SidebarAgentIndicator state={badge} />
            </span>
          </span>
          <strong class="sidebar-flow-name" dir="auto">
            {nodeProps.channel.name}
          </strong>
        </ContextMenu.Trigger>
        <SidebarChannelContextMenu channel={nodeProps.channel} pinned={false} />
      </ContextMenu.Root>
    </SidebarNameTooltip>
  );
}
