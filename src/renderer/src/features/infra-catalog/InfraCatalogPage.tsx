import type { GitHubRepoSummary, InfraCatalogType } from "@openbot/contracts/ipc";
import { AGENT_WELCOME_CAPABILITY } from "@openbot/contracts/team-protocol/current";
import {
  Badge,
  Blocks,
  Button,
  ConfirmDialog,
  Crown,
  Download,
  ExternalLink,
  Field,
  NativeSelect,
  RefreshCw,
  SlidingTabs,
  Sparkles,
  Spinner,
  Star,
  Textarea,
  UsersRound,
} from "@openbot/ui";
import { PageHeader } from "@openbot/ui/features/window/PageHeader";
import { useText } from "@openbot/ui/text";
import { createMemo, createSignal, createStore, For, Show } from "solid-js";
import { actionToast } from "../../action-toast";
import { useNavigation } from "../../navigation";
import { useAgents } from "../agents/agents-context";
import { useChannels } from "../channels/channels-context";
import { useConversation } from "../conversation/conversation-context";
import { useServers } from "../servers/servers-context";
import { useSidebar } from "../sidebar/sidebar-context";
import { useUsage } from "../usage/usage-context";
import { createPageHeaderFrame } from "../window/page-header-frame";
import { useWindowPage } from "../window/window-page-context";
import { InfraOrchestratorsPanel } from "./InfraOrchestratorsPanel";
import { createInfraCatalogController, type LiveRepos } from "./infra-catalog-controller";
import { infraCatalogPort } from "./infra-catalog-port";
import { chooseReposPrompt } from "./infra-catalog-prompt";
import { createInfraTeam } from "./infra-catalog-team";
import { createOrchestratorController } from "./infra-orchestrator-controller";

interface RepoRow {
  fullName: string;
  url: string;
  stars: number;
  license: string | null;
  pushedAt: string | null;
  summary: string | null;
  stack: string | null;
}

function liveRow(repo: GitHubRepoSummary): RepoRow {
  return {
    fullName: repo.fullName,
    url: repo.url,
    stars: repo.stars,
    license: repo.license,
    pushedAt: repo.pushedAt,
    summary: repo.description,
    stack: repo.language,
  };
}

export function InfraCatalogPage() {
  const { t, format, errorMessage } = useText();
  const usage = useUsage();
  const windowPage = useWindowPage();
  const { agentList, activeAgentId } = useAgents();
  const { activeServer, activeServerId, activeServerSupportsCapability } = useServers();
  const conversation = useConversation();
  const navigation = useNavigation();
  const channels = useChannels();
  const sidebar = useSidebar();
  const catalog = createInfraCatalogController(infraCatalogPort);
  const orchestrators = createOrchestratorController(infraCatalogPort);
  const orchestratorsShown = () => catalog.selected() === null && usage.state.infraTab === "orchestrators";
  const headerFrame = createPageHeaderFrame();
  const local = () => activeServer()?.kind !== "remote";
  const defaultAgentId = () => {
    const agents = agentList();
    return agents.find((agent) => agent.id === activeAgentId())?.id ?? agents[0]?.id ?? "";
  };
  const [choose, setChoose] = createStore({ agentId: "", goal: "", sending: false });
  const chosenAgentId = () =>
    agentList().some((agent) => agent.id === choose.agentId) ? choose.agentId : defaultAgentId();
  const [teamOpen, setTeamOpen] = createSignal(false);
  const [teamError, setTeamError] = createSignal<string | null>(null);
  const [clone, setClone] = createStore<{ repo: string | null; agentId: string; error: string | null }>({
    repo: null,
    agentId: "",
    error: null,
  });
  const cloneAgentId = () =>
    agentList().some((agent) => agent.id === clone.agentId) ? clone.agentId : defaultAgentId();

  const pushedDate = (pushedAt: string | null) => {
    if (!pushedAt) return null;
    const time = Date.parse(pushedAt);
    return Number.isNaN(time) ? pushedAt : format.date(time, { dateStyle: "medium" });
  };

  const liveState = createMemo<LiveRepos>(() => {
    const type = catalog.selected();
    return (type ? catalog.state.live[type.id] : undefined) ?? { phase: "idle" };
  });
  const limitedLive = () => {
    const live = liveState();
    return live.phase === "limited" ? live : null;
  };
  const failedLive = () => {
    const live = liveState();
    return live.phase === "failed" ? live : null;
  };
  const foundLive = () => {
    const live = liveState();
    return live.phase === "found" ? live : null;
  };

  async function sendToAgent(type: InfraCatalogType) {
    const agentId = chosenAgentId();
    if (!agentId || choose.sending) return;
    setChoose((draft) => {
      draft.sending = true;
    });
    try {
      const body = chooseReposPrompt({ type, live: catalog.liveRepos(type.id), goal: choose.goal });
      const result = await conversation.sendMessage(body, [], null, { agentId, serverId: activeServerId() });
      if ("error" in result && result.error) {
        actionToast.error(result.error);
        return;
      }
      setChoose((draft) => {
        draft.goal = "";
      });
      windowPage.showAgents();
      navigation.selectAgent(agentId);
    } catch (error) {
      actionToast.error(errorMessage(error, t("infraCatalog.choose.failed")));
    } finally {
      setChoose((draft) => {
        draft.sending = false;
      });
    }
  }

  async function createTeam(type: InfraCatalogType) {
    setTeamError(null);
    try {
      const team = await createInfraTeam(type, {
        port: infraCatalogPort(),
        welcomeSupported: local() || activeServerSupportsCapability(AGENT_WELCOME_CAPABILITY),
        channels: { supported: channels.supported, command: (input) => channels.command(input) },
        sidebar: {
          supported: activeServerSupportsCapability("sidebar-layout"),
          layout: sidebar.sidebarLayout,
          apply: sidebar.applySidebarLayoutAction,
        },
      });
      setTeamOpen(false);
      const partial = team.failedNames.length > 0;
      const title = partial
        ? t("infraCatalog.team.partial", {
            created: team.agentIds.length,
            total: team.total,
            names: format.list(team.failedNames),
          })
        : t("infraCatalog.team.created");
      if (team.instructionsFailed > 0)
        actionToast.warning(title, {
          description: t("infraCatalog.team.instructionsFailed", { count: team.instructionsFailed }),
        });
      else if (partial) actionToast.warning(title);
      else actionToast.success(title);
      const channelId = team.channelId;
      if (channelId) {
        windowPage.showAgents();
        void channels.open(channelId);
      } else if (team.leadAgentId) {
        windowPage.showAgents();
        navigation.selectAgent(team.leadAgentId);
      }
    } catch (error) {
      setTeamError(errorMessage(error, t("infraCatalog.team.failed")));
    }
  }

  async function cloneRepo() {
    const repo = clone.repo;
    const agentId = cloneAgentId();
    if (!repo || !agentId) return;
    setClone((draft) => {
      draft.error = null;
    });
    try {
      const result = await infraCatalogPort().githubRepos.download({ fullName: repo, agentId });
      setClone((draft) => {
        draft.repo = null;
      });
      const done = t("infraCatalog.clone.done", { repo: result.fullName, path: result.path });
      if (result.skipped > 0)
        actionToast.success(done, { description: t("infraCatalog.clone.skipped", { count: result.skipped }) });
      else actionToast.success(done);
    } catch (error) {
      setClone((draft) => {
        draft.error = errorMessage(error, t("infraCatalog.clone.failed"));
      });
    }
  }

  const RepoList = (props: { rows: readonly RepoRow[] }) => (
    <ul class="infra-catalog-repos">
      <For each={props.rows} keyed={(row) => row.fullName}>
        {(row) => (
          <li class="infra-catalog-repo">
            <div class="infra-catalog-repo-main">
              <span class="infra-catalog-repo-name">{row().fullName}</span>
              <Show when={row().summary}>{(summary) => <p class="infra-catalog-muted">{summary()}</p>}</Show>
              <div class="infra-catalog-repo-meta">
                <span class="infra-catalog-repo-stat">
                  <Star aria-hidden="true" />
                  {t("infraCatalog.repos.stars", { count: row().stars })}
                </span>
                <Badge variant="outline">{row().license ?? t("infraCatalog.repos.noLicense")}</Badge>
                <Show when={pushedDate(row().pushedAt)}>
                  {(date) => <span>{t("infraCatalog.repos.pushed", { date: date() })}</span>}
                </Show>
                <Show when={row().stack}>{(stack) => <Badge variant="secondary">{stack()}</Badge>}</Show>
              </div>
            </div>
            <div class="infra-catalog-repo-actions">
              <Button variant="ghost" size="sm" onClick={() => void infraCatalogPort().openUrl(row().url)}>
                <ExternalLink aria-hidden="true" />
                {t("infraCatalog.repos.open")}
              </Button>
              <Show when={local()}>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={agentList().length === 0}
                  onClick={() =>
                    setClone((draft) => {
                      draft.repo = row().fullName;
                      draft.error = null;
                    })
                  }
                >
                  <Download aria-hidden="true" />
                  {t("infraCatalog.repos.clone")}
                </Button>
              </Show>
            </div>
          </li>
        )}
      </For>
    </ul>
  );

  const AgentOptions = () => (
    <For each={agentList()} keyed={(agent) => agent.id}>
      {(agent) => <option value={agent().id}>{agent().name}</option>}
    </For>
  );

  return (
    <section class="infra-catalog" aria-label={t("infraCatalog.label")}>
      <PageHeader
        class="infra-catalog-header"
        title={catalog.selected()?.name ?? t("infraCatalog.title")}
        path={
          catalog.selected() ? [{ title: t("infraCatalog.title"), onSelect: () => catalog.select(null) }] : undefined
        }
        onBack={usage.closeUsage}
        frame={headerFrame()}
      />
      <div class="infra-catalog-body">
        <Show when={catalog.selected() === null}>
          <SlidingTabs.Root
            value={usage.state.infraTab}
            onChange={(value) => {
              if (value === "catalog" || value === "orchestrators") usage.setInfraTab(value);
            }}
          >
            <SlidingTabs.List aria-label={t("infraCatalog.tab.label")}>
              <SlidingTabs.Trigger value="catalog">{t("infraCatalog.tab.catalog")}</SlidingTabs.Trigger>
              <SlidingTabs.Trigger value="orchestrators">{t("infraCatalog.tab.orchestrators")}</SlidingTabs.Trigger>
            </SlidingTabs.List>
          </SlidingTabs.Root>
        </Show>
        <Show when={orchestratorsShown()}>
          <InfraOrchestratorsPanel controller={orchestrators} local={local()} />
        </Show>
        <Show when={!orchestratorsShown() && catalog.state.phase === "loading"}>
          <p class="infra-catalog-muted" role="status">
            <Spinner />
            {t("infraCatalog.loading")}
          </p>
        </Show>
        <Show when={!orchestratorsShown() && catalog.state.phase === "failed"}>
          <div class="infra-catalog-notice" role="alert">
            <p>{t("infraCatalog.loadFailed")}</p>
            <Button variant="secondary" onClick={() => void catalog.load()}>
              {t("common.retry")}
            </Button>
          </div>
        </Show>
        <Show when={!orchestratorsShown() && catalog.state.phase === "ready" ? catalog.state.catalog : null}>
          {(data) => (
            <Show
              when={catalog.selected()}
              fallback={
                <>
                  <p class="infra-catalog-muted">{t("infraCatalog.intro")}</p>
                  <ul class="infra-catalog-grid" aria-label={t("infraCatalog.types")}>
                    <For each={data().types} keyed={(type) => type.id}>
                      {(type) => (
                        <li>
                          <Button
                            variant="outline"
                            class="infra-catalog-card"
                            onClick={() => catalog.select(type().id)}
                          >
                            <span class="infra-catalog-card-title">
                              <Blocks aria-hidden="true" />
                              {type().name}
                            </span>
                            <span class="infra-catalog-card-text">{type().description}</span>
                            <span class="infra-catalog-card-meta">
                              {t("infraCatalog.type.repos", { count: type().repos.length })}
                              {" · "}
                              {t("infraCatalog.type.team", { count: type().team.length })}
                            </span>
                          </Button>
                        </li>
                      )}
                    </For>
                  </ul>
                </>
              }
            >
              {(type) => (
                <div class="infra-catalog-detail">
                  <p class="infra-catalog-muted">{type().description}</p>

                  <section class="infra-catalog-section" aria-label={t("infraCatalog.choose.title")}>
                    <h3 class="infra-catalog-heading">
                      <Sparkles aria-hidden="true" />
                      {t("infraCatalog.choose.title")}
                    </h3>
                    <p class="infra-catalog-muted">{t("infraCatalog.choose.description")}</p>
                    <Show when={agentList().length > 0} fallback={<p>{t("infraCatalog.choose.noAgents")}</p>}>
                      <div class="infra-catalog-choose">
                        <Field label={t("infraCatalog.choose.agent")}>
                          <NativeSelect
                            value={chosenAgentId()}
                            onChange={(event) => {
                              const value = event.currentTarget.value;
                              setChoose((draft) => {
                                draft.agentId = value;
                              });
                            }}
                          >
                            <AgentOptions />
                          </NativeSelect>
                        </Field>
                        <Field label={t("infraCatalog.choose.goal")} class="infra-catalog-goal">
                          <Textarea
                            rows={2}
                            value={choose.goal}
                            placeholder={t("infraCatalog.choose.goalPlaceholder")}
                            onValueChange={(goal) =>
                              setChoose((draft) => {
                                draft.goal = goal;
                              })
                            }
                          />
                        </Field>
                        <Button disabled={choose.sending} onClick={() => void sendToAgent(type())}>
                          <Sparkles aria-hidden="true" />
                          {t("infraCatalog.choose.send")}
                        </Button>
                      </div>
                    </Show>
                  </section>

                  <section class="infra-catalog-section" aria-label={t("infraCatalog.stacks.title")}>
                    <h3 class="infra-catalog-heading">{t("infraCatalog.stacks.title")}</h3>
                    <div class="infra-catalog-stacks">
                      <For each={type().stacks} keyed={(stack) => stack.name}>
                        {(stack) => (
                          <div class="infra-catalog-stack">
                            <span class="infra-catalog-repo-name">{stack().name}</span>
                            <div class="infra-catalog-chips">
                              <For each={stack().components}>
                                {(component) => <Badge variant="secondary">{component}</Badge>}
                              </For>
                            </div>
                            <p class="infra-catalog-muted">
                              <strong>{t("infraCatalog.stacks.whenToUse")}</strong> {stack().whenToUse}
                            </p>
                          </div>
                        )}
                      </For>
                    </div>
                  </section>

                  <section class="infra-catalog-section" aria-label={t("infraCatalog.repos.title")}>
                    <div class="infra-catalog-section-top">
                      <h3 class="infra-catalog-heading">{t("infraCatalog.repos.title")}</h3>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={liveState().phase === "loading"}
                        onClick={() =>
                          void catalog.refreshLive(type(), (error) =>
                            errorMessage(error, t("infraCatalog.repos.searchFailed")),
                          )
                        }
                      >
                        <RefreshCw aria-hidden="true" />
                        {liveState().phase === "loading"
                          ? t("infraCatalog.repos.refreshing")
                          : t("infraCatalog.repos.refresh")}
                      </Button>
                    </div>
                    <h4 class="infra-catalog-subheading">{t("infraCatalog.repos.curated")}</h4>
                    <RepoList rows={type().repos} />
                    <Show when={liveState().phase !== "idle"}>
                      <h4 class="infra-catalog-subheading">{t("infraCatalog.repos.live")}</h4>
                    </Show>
                    <Show when={liveState().phase === "loading"}>
                      <p class="infra-catalog-muted" role="status">
                        <Spinner />
                        {t("infraCatalog.repos.refreshing")}
                      </p>
                    </Show>
                    <Show when={limitedLive()}>
                      {(limited) => (
                        <p class="infra-catalog-notice" role="status">
                          {limited().resetAt
                            ? t("infraCatalog.repos.rateLimitedAt", {
                                time: format.date(Date.parse(limited().resetAt ?? ""), { timeStyle: "short" }),
                              })
                            : t("infraCatalog.repos.rateLimited")}
                        </p>
                      )}
                    </Show>
                    <Show when={failedLive()}>
                      {(failed) => (
                        <p class="infra-catalog-notice" role="alert">
                          {failed().error}
                        </p>
                      )}
                    </Show>
                    <Show when={foundLive()}>
                      {(found) => (
                        <Show
                          when={found().repos.length > 0}
                          fallback={<p class="infra-catalog-muted">{t("infraCatalog.repos.noLive")}</p>}
                        >
                          <Show when={found().cached}>
                            <p class="infra-catalog-muted">{t("infraCatalog.repos.cached")}</p>
                          </Show>
                          <RepoList rows={found().repos.map(liveRow)} />
                        </Show>
                      )}
                    </Show>
                    <Show when={!local()}>
                      <p class="infra-catalog-muted">{t("infraCatalog.clone.localOnly")}</p>
                    </Show>
                  </section>

                  <section class="infra-catalog-section" aria-label={t("infraCatalog.hosting.title")}>
                    <h3 class="infra-catalog-heading">{t("infraCatalog.hosting.title")}</h3>
                    <div class="infra-catalog-chips">
                      <For each={type().hosting}>{(host) => <Badge variant="info-light">{host}</Badge>}</For>
                    </div>
                  </section>

                  <section class="infra-catalog-section" aria-label={t("infraCatalog.team.title")}>
                    <div class="infra-catalog-section-top">
                      <h3 class="infra-catalog-heading">
                        <UsersRound aria-hidden="true" />
                        {t("infraCatalog.team.title")}
                      </h3>
                      <Button
                        size="sm"
                        onClick={() => {
                          setTeamError(null);
                          setTeamOpen(true);
                        }}
                      >
                        {t("infraCatalog.team.create")}
                      </Button>
                    </div>
                    <ul class="infra-catalog-team">
                      <For each={type().team} keyed={(role) => role.id}>
                        {(role) => (
                          <li class="infra-catalog-stack">
                            <span class="infra-catalog-repo-name">
                              {role().name}
                              <Show when={role().lead}>
                                <Badge variant="warning-light">
                                  <Crown aria-hidden="true" />
                                  {t("infraCatalog.team.lead")}
                                </Badge>
                              </Show>
                            </span>
                            <p class="infra-catalog-muted">{role().instructions}</p>
                          </li>
                        )}
                      </For>
                    </ul>
                  </section>

                  <ConfirmDialog
                    open={teamOpen()}
                    tone="default"
                    icon={<UsersRound />}
                    title={t("infraCatalog.team.confirmTitle", { count: type().team.length })}
                    description={t("infraCatalog.team.confirmDescription")}
                    confirmLabel={t("infraCatalog.team.confirm")}
                    pendingLabel={t("infraCatalog.team.creating")}
                    error={teamError() ?? undefined}
                    onCancel={() => setTeamOpen(false)}
                    onConfirm={() => createTeam(type())}
                  >
                    <ul class="infra-catalog-confirm-list">
                      <For each={type().team} keyed={(role) => role.id}>
                        {(role) => (
                          <li>
                            {role().name}
                            <Show when={role().lead}>
                              <Badge variant="warning-light">{t("infraCatalog.team.lead")}</Badge>
                            </Show>
                          </li>
                        )}
                      </For>
                    </ul>
                  </ConfirmDialog>

                  <ConfirmDialog
                    open={clone.repo !== null}
                    tone="default"
                    icon={<Download />}
                    title={t("infraCatalog.clone.title", { repo: clone.repo ?? "" })}
                    description={t("infraCatalog.clone.description")}
                    confirmLabel={t("infraCatalog.clone.confirm")}
                    error={clone.error ?? undefined}
                    onCancel={() =>
                      setClone((draft) => {
                        draft.repo = null;
                      })
                    }
                    onConfirm={cloneRepo}
                  >
                    <Field label={t("infraCatalog.clone.agent")}>
                      <NativeSelect
                        value={cloneAgentId()}
                        onChange={(event) => {
                          const value = event.currentTarget.value;
                          setClone((draft) => {
                            draft.agentId = value;
                          });
                        }}
                      >
                        <AgentOptions />
                      </NativeSelect>
                    </Field>
                  </ConfirmDialog>
                </div>
              )}
            </Show>
          )}
        </Show>
      </div>
    </section>
  );
}
