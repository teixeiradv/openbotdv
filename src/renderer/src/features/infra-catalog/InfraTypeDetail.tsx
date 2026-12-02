import type { InfraCatalogType } from "@openbot/contracts/ipc";
import { AGENT_WELCOME_CAPABILITY } from "@openbot/contracts/team-protocol/current";
import {
  Badge,
  Button,
  ConfirmDialog,
  Crown,
  Field,
  Heading,
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
  SlidingTabs,
  Sparkles,
  Text,
  Textarea,
  UsersRound,
} from "@openbot/ui";
import { useText } from "@openbot/ui/text";
import { createMemo, createSignal, createStore, For, Show } from "solid-js";
import { actionToast } from "../../action-toast";
import { useNavigation } from "../../navigation";
import { useAgents } from "../agents/agents-context";
import { useChannels } from "../channels/channels-context";
import { useConversation } from "../conversation/conversation-context";
import { useServers } from "../servers/servers-context";
import { useSidebar } from "../sidebar/sidebar-context";
import { useWindowPage } from "../window/window-page-context";
import { AgentPicker, useDefaultAgentId } from "./InfraRepoDialogs";
import { InfraRepoList, type RepoImportRequest } from "./InfraRepoList";
import { InfraSearchField, InfraSearchResults, InfraSortSelect } from "./InfraSearchResults";
import type { InfraCatalogController } from "./infra-catalog-controller";
import { infraCatalogPort } from "./infra-catalog-port";
import { chooseReposPrompt } from "./infra-catalog-prompt";
import { createInfraTeam } from "./infra-catalog-team";
import { curatedRepoRow, type RepoActions } from "./infra-repo-actions";
import { liveQuery } from "./infra-repo-search";

type DetailTab = "repos" | "stacks" | "team";

export function InfraTypeDetail(props: {
  type: InfraCatalogType;
  catalog: InfraCatalogController;
  actions: RepoActions;
  local: boolean;
  onImport: (request: RepoImportRequest) => void;
}) {
  const { t, format, errorMessage } = useText();
  const { agentList } = useAgents();
  const { activeServerId, activeServerSupportsCapability } = useServers();
  const conversation = useConversation();
  const navigation = useNavigation();
  const windowPage = useWindowPage();
  const channels = useChannels();
  const sidebar = useSidebar();
  const pickAgent = useDefaultAgentId();
  const [tab, setTab] = createSignal<DetailTab>("repos");
  const [refine, setRefine] = createSignal("");
  const [team, setTeam] = createStore<{ open: boolean; error: string | null }>({ open: false, error: null });
  const [choose, setChoose] = createStore<{ open: boolean; agentId: string; goal: string; error: string | null }>({
    open: false,
    agentId: "",
    goal: "",
    error: null,
  });
  const search = () => props.catalog.typeSearch(props.type);
  const curated = createMemo(() => props.type.repos.map(curatedRepoRow));
  const lead = () => props.type.team.find((role) => role.lead) ?? null;

  function runSearch(text: string, immediate: boolean) {
    const query = liveQuery(text.trim() ? `${text} ${props.type.searchQuery}` : props.type.searchQuery);
    if (immediate) search().run(query);
    else search().schedule(query);
  }

  async function createTeam() {
    setTeam((draft) => {
      draft.error = null;
    });
    try {
      const result = await createInfraTeam(props.type, {
        port: infraCatalogPort(),
        welcomeSupported: props.local || activeServerSupportsCapability(AGENT_WELCOME_CAPABILITY),
        channels: { supported: channels.supported, command: (input) => channels.command(input) },
        sidebar: {
          supported: activeServerSupportsCapability("sidebar-layout"),
          layout: sidebar.sidebarLayout,
          apply: sidebar.applySidebarLayoutAction,
        },
      });
      setTeam((draft) => {
        draft.open = false;
      });
      const partial = result.failedNames.length > 0;
      const title = partial
        ? t("infraCatalog.team.partial", {
            created: result.agentIds.length,
            total: result.total,
            names: format.list(result.failedNames),
          })
        : t("infraCatalog.team.created");
      const notes = [
        result.instructionsFailed > 0
          ? t("infraCatalog.team.instructionsFailed", { count: result.instructionsFailed })
          : null,
        result.channelId === null && result.agentIds.length > 1 ? t("infraCatalog.team.noChannel") : null,
      ].filter((note) => note !== null);
      if (partial || notes.length > 0) actionToast.warning(title, { description: notes.join(" ") });
      else actionToast.success(title);
      windowPage.showAgents();
      if (result.channelId) void channels.open(result.channelId);
      else if (result.leadAgentId) navigation.selectAgent(result.leadAgentId);
    } catch (error) {
      setTeam((draft) => {
        draft.error = errorMessage(error, t("infraCatalog.team.failed"));
      });
    }
  }

  async function sendToAgent() {
    const agentId = pickAgent(choose.agentId);
    if (!agentId) return;
    setChoose((draft) => {
      draft.error = null;
    });
    try {
      const live = search().state.phase === "ready" ? search().state.repos : [];
      const body = chooseReposPrompt({ type: props.type, live, goal: choose.goal });
      const result = await conversation.sendMessage(body, [], null, { agentId, serverId: activeServerId() });
      if ("error" in result && result.error) {
        const message = result.error;
        setChoose((draft) => {
          draft.error = message;
        });
        return;
      }
      setChoose((draft) => {
        draft.open = false;
        draft.goal = "";
      });
      actionToast.success(t("infraCatalog.choose.sent"));
      windowPage.showAgents();
      navigation.selectAgent(agentId);
    } catch (error) {
      setChoose((draft) => {
        draft.error = errorMessage(error, t("infraCatalog.choose.failed"));
      });
    }
  }

  return (
    <article class="infra-detail" aria-label={props.type.name}>
      <header class="infra-detail-head">
        <div class="infra-detail-title">
          <Heading as="h3" size="lg">
            {props.type.name}
          </Heading>
          <Text as="p" tone="secondary" variant="body">
            {props.type.description}
          </Text>
        </div>
        <div class="infra-detail-actions">
          <Button
            disabled={agentList().length === 0}
            variant="outline"
            onClick={() =>
              setChoose((draft) => {
                draft.open = true;
                draft.error = null;
              })
            }
          >
            <Sparkles aria-hidden="true" />
            {t("infraCatalog.choose.open")}
          </Button>
          <Button
            onClick={() =>
              setTeam((draft) => {
                draft.open = true;
                draft.error = null;
              })
            }
          >
            <UsersRound aria-hidden="true" />
            {t("infraCatalog.team.create")}
          </Button>
        </div>
      </header>

      <SlidingTabs.Root
        value={tab()}
        onChange={(value) => {
          if (value === "repos" || value === "stacks" || value === "team") setTab(value);
        }}
      >
        <SlidingTabs.List aria-label={t("infraCatalog.detail.tabs")}>
          <SlidingTabs.Trigger value="repos">{t("infraCatalog.repos.title")}</SlidingTabs.Trigger>
          <SlidingTabs.Trigger value="stacks">{t("infraCatalog.stacks.title")}</SlidingTabs.Trigger>
          <SlidingTabs.Trigger value="team">{t("infraCatalog.team.title")}</SlidingTabs.Trigger>
        </SlidingTabs.List>
      </SlidingTabs.Root>

      <Show when={tab() === "repos"}>
        <section class="infra-section" aria-label={t("infraCatalog.repos.curated")}>
          <div class="infra-section-head">
            <Heading as="h4" size="sm">
              {t("infraCatalog.repos.curated")}
            </Heading>
            <Text tone="muted" variant="caption">
              {t("infraCatalog.repos.curatedHint")}
            </Text>
          </div>
          <InfraRepoList
            rows={curated()}
            label={t("infraCatalog.repos.curated")}
            actions={props.actions}
            canAct={props.local}
            onImport={props.onImport}
          />
        </section>
        <section class="infra-section" aria-label={t("infraCatalog.repos.live")}>
          <div class="infra-section-head">
            <Heading as="h4" size="sm">
              {t("infraCatalog.repos.live")}
            </Heading>
            <Text tone="muted" variant="caption">
              {t("infraCatalog.search.liveHint")}
            </Text>
          </div>
          <div class="infra-search-bar">
            <InfraSearchField
              value={refine()}
              label={t("infraCatalog.search.refineLabel")}
              placeholder={t("infraCatalog.search.refinePlaceholder")}
              onInput={(value) => {
                setRefine(value);
                runSearch(value, false);
              }}
              onSubmit={() => runSearch(refine(), true)}
            />
            <InfraSortSelect
              value={search().state.sort}
              onChange={(sort) => search().run(search().state.query || liveQuery(props.type.searchQuery), sort)}
            />
          </div>
          <InfraSearchResults
            search={search()}
            label={t("infraCatalog.repos.live")}
            actions={props.actions}
            canAct={props.local}
            onImport={props.onImport}
          />
        </section>
        <Show when={!props.local}>
          <Text tone="muted" variant="body-sm">
            {t("infraCatalog.clone.localOnly")}
          </Text>
        </Show>
      </Show>

      <Show when={tab() === "stacks"}>
        <section class="infra-section" aria-label={t("infraCatalog.stacks.title")}>
          <ItemGroup>
            <For each={props.type.stacks} keyed={(stack) => stack.name}>
              {(stack) => (
                <Item size="spacious">
                  <ItemContent>
                    <ItemTitle>{stack().name}</ItemTitle>
                    <ItemDescription>{stack().whenToUse}</ItemDescription>
                    <div class="infra-chip-row">
                      <For each={stack().components}>
                        {(component) => <Badge variant="secondary">{component}</Badge>}
                      </For>
                    </div>
                  </ItemContent>
                </Item>
              )}
            </For>
          </ItemGroup>
        </section>
        <section class="infra-section" aria-label={t("infraCatalog.hosting.title")}>
          <Heading as="h4" size="sm">
            {t("infraCatalog.hosting.title")}
          </Heading>
          <div class="infra-chip-row">
            <For each={props.type.hosting}>{(host) => <Badge variant="info-light">{host}</Badge>}</For>
          </div>
        </section>
      </Show>

      <Show when={tab() === "team"}>
        <section class="infra-section" aria-label={t("infraCatalog.team.title")}>
          <Text tone="secondary" variant="body-sm">
            {t("infraCatalog.team.intro", { count: props.type.team.length })}
          </Text>
          <ItemGroup>
            <For each={props.type.team} keyed={(role) => role.id}>
              {(role) => (
                <Item size="spacious">
                  <ItemContent>
                    <ItemTitle class="infra-role-title">
                      {role().name}
                      <Show when={role().lead}>
                        <Badge variant="warning-light">
                          <Crown aria-hidden="true" />
                          {t("infraCatalog.team.lead")}
                        </Badge>
                      </Show>
                    </ItemTitle>
                    <ItemDescription class="infra-role-text">{role().instructions}</ItemDescription>
                  </ItemContent>
                </Item>
              )}
            </For>
          </ItemGroup>
        </section>
      </Show>

      <ConfirmDialog
        open={team.open}
        tone="default"
        icon={<UsersRound />}
        title={t("infraCatalog.team.confirmTitle", { count: props.type.team.length })}
        description={t("infraCatalog.team.confirmDescription")}
        confirmLabel={t("infraCatalog.team.confirm")}
        pendingLabel={t("infraCatalog.team.creating")}
        error={team.error ?? undefined}
        onCancel={() =>
          setTeam((draft) => {
            draft.open = false;
          })
        }
        onConfirm={createTeam}
      >
        <ul class="infra-confirm-list">
          <For each={props.type.team} keyed={(role) => role.id}>
            {(role) => (
              <li>
                <Text variant="body-sm">{role().name}</Text>
                <Show when={role().lead}>
                  <Badge variant="warning-light">{t("infraCatalog.team.lead")}</Badge>
                </Show>
              </li>
            )}
          </For>
        </ul>
        <Show when={lead()}>
          {(leader) => (
            <Text tone="muted" variant="caption">
              {t("infraCatalog.team.leadNote", { lead: leader().name })}
            </Text>
          )}
        </Show>
      </ConfirmDialog>

      <ConfirmDialog
        open={choose.open}
        tone="default"
        icon={<Sparkles />}
        title={t("infraCatalog.choose.title")}
        description={t("infraCatalog.choose.description")}
        confirmLabel={t("infraCatalog.choose.send")}
        pendingLabel={t("infraCatalog.choose.sending")}
        initialFocus="field"
        error={choose.error ?? undefined}
        onCancel={() =>
          setChoose((draft) => {
            draft.open = false;
          })
        }
        onConfirm={sendToAgent}
      >
        <div class="infra-dialog-body">
          <AgentPicker
            label={t("infraCatalog.choose.agent")}
            value={pickAgent(choose.agentId)}
            onChange={(value) =>
              setChoose((draft) => {
                draft.agentId = value;
              })
            }
          />
          <Field label={t("infraCatalog.choose.goal")}>
            <Textarea
              rows={3}
              value={choose.goal}
              placeholder={t("infraCatalog.choose.goalPlaceholder")}
              onValueChange={(goal) =>
                setChoose((draft) => {
                  draft.goal = goal;
                })
              }
            />
          </Field>
        </div>
      </ConfirmDialog>
    </article>
  );
}
