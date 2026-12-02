import { GITHUB_REPO_LIMITS, type GithubSkillSource } from "@openbot/contracts/ipc";
import {
  Badge,
  Bot,
  Button,
  Checkbox,
  ConfirmDialog,
  Crown,
  Download,
  ExternalLink,
  Field,
  Input,
  NativeSelect,
  Puzzle,
  ScanLine,
  Search,
  Spinner,
  Star,
  TriangleAlert,
  UsersRound,
} from "@openbot/ui";
import { useText } from "@openbot/ui/text";
import { createMemo, createStore, For, Show } from "solid-js";
import { actionToast } from "../../action-toast";
import { useNavigation } from "../../navigation";
import { useAgents } from "../agents/agents-context";
import { useChannels } from "../channels/channels-context";
import { useServers } from "../servers/servers-context";
import { useSidebar } from "../sidebar/sidebar-context";
import { useWindowPage } from "../window/window-page-context";
import { infraCatalogPort } from "./infra-catalog-port";
import type { RepoAgentFile, RepoClassification } from "./infra-orchestrator-classify";
import type { createOrchestratorController, RepoAnalysis } from "./infra-orchestrator-controller";
import {
  AGENT_IMPORT_LIMIT,
  defaultAgentPick,
  importRepoAgents,
  installRepoSkills,
  readRepoSkills,
} from "./infra-orchestrator-import";
import { ORCHESTRATOR_PRESETS, type ScoredOrchestratorRepo } from "./infra-orchestrator-search";

type OrchestratorController = ReturnType<typeof createOrchestratorController>;

type SkillsRead = { phase: "loading" } | { phase: "found"; source: GithubSkillSource } | { phase: "failed" };

interface ImportTarget {
  entry: ScoredOrchestratorRepo;
  ref: string;
  classification: RepoClassification;
}

interface ImportState {
  kind: "skill" | "agent" | "clone" | null;
  target: ImportTarget | null;
  agentId: string;
  skills: SkillsRead;
  skillIds: string[];
  agentPaths: string[];
  asTeam: boolean;
  error: string | null;
}

export function InfraOrchestratorsPanel(props: { controller: OrchestratorController; local: boolean }) {
  const { t, format, errorMessage } = useText();
  const windowPage = useWindowPage();
  const navigation = useNavigation();
  const channels = useChannels();
  const sidebar = useSidebar();
  const { agentList, activeAgentId } = useAgents();
  const { activeServerSupportsCapability } = useServers();
  const search = () => props.controller.state;
  const [dialog, setDialog] = createStore<ImportState>({
    kind: null,
    target: null,
    agentId: "",
    skills: { phase: "loading" },
    skillIds: [],
    agentPaths: [],
    asTeam: false,
    error: null,
  });
  const defaultAgentId = () => {
    const agents = agentList();
    return agents.find((agent) => agent.id === activeAgentId())?.id ?? agents[0]?.id ?? "";
  };
  const targetAgentId = () =>
    agentList().some((agent) => agent.id === dialog.agentId) ? dialog.agentId : defaultAgentId();
  const canSearch = () =>
    search().phase !== "searching" && (search().presets.length > 0 || search().extra.trim().length > 0);

  const shortTime = (value: string | null) => {
    if (!value) return null;
    const time = Date.parse(value);
    return Number.isNaN(time) ? null : format.date(time, { timeStyle: "short" });
  };
  const pushedDate = (pushedAt: string | null) => {
    if (!pushedAt) return null;
    const time = Date.parse(pushedAt);
    return Number.isNaN(time) ? null : format.date(time, { dateStyle: "medium" });
  };

  const selectedAgentFiles = createMemo<RepoAgentFile[]>(() => {
    const target = dialog.target;
    if (!target) return [];
    return target.classification.agentFiles.filter((file) => dialog.agentPaths.includes(file.path));
  });
  const teamLead = createMemo(() => selectedAgentFiles().find((file) => file.lead) ?? null);

  function closeDialog() {
    setDialog((draft) => {
      draft.kind = null;
      draft.target = null;
      draft.error = null;
    });
  }

  function openImport(kind: "skill" | "agent" | "clone", target: ImportTarget) {
    setDialog((draft) => {
      draft.kind = kind;
      draft.target = target;
      draft.error = null;
      draft.asTeam = false;
      draft.skillIds = [];
      draft.skills = { phase: "loading" };
      draft.agentPaths = kind === "agent" ? defaultAgentPick(target.classification.agentFiles) : [];
    });
    if (kind === "skill") void loadSkills(target.entry.repo.fullName);
    if (kind === "agent")
      setDialog((draft) => {
        draft.asTeam = target.classification.agentFiles.some(
          (file) => file.lead && draft.agentPaths.includes(file.path),
        );
      });
  }

  async function loadSkills(fullName: string) {
    try {
      const source = await readRepoSkills(infraCatalogPort(), fullName);
      if (dialog.target?.entry.repo.fullName !== fullName) return;
      setDialog((draft) => {
        draft.skills = { phase: "found", source };
        draft.skillIds = source.skills.map((skill) => skill.id);
      });
    } catch (error) {
      if (dialog.target?.entry.repo.fullName !== fullName) return;
      setDialog((draft) => {
        draft.skills = { phase: "failed" };
        draft.error = errorMessage(error, t("infraCatalog.orchestrators.skills.readFailed"));
      });
    }
  }

  function toggleSkill(id: string, checked: boolean) {
    setDialog((draft) => {
      draft.skillIds = checked
        ? [...draft.skillIds.filter((current) => current !== id), id]
        : draft.skillIds.filter((current) => current !== id);
    });
  }

  function toggleAgentFile(path: string, checked: boolean) {
    setDialog((draft) => {
      if (!checked) draft.agentPaths = draft.agentPaths.filter((current) => current !== path);
      else if (!draft.agentPaths.includes(path) && draft.agentPaths.length < AGENT_IMPORT_LIMIT)
        draft.agentPaths = [...draft.agentPaths, path];
    });
  }

  function failWith(error: string) {
    setDialog((draft) => {
      draft.error = error;
    });
  }

  async function confirmSkills(target: ImportTarget) {
    const agentId = targetAgentId();
    if (!agentId || dialog.skills.phase !== "found") return;
    if (dialog.skillIds.length === 0) return failWith(t("infraCatalog.orchestrators.skills.noneSelected"));
    const result = await installRepoSkills(infraCatalogPort(), agentId, dialog.skillIds);
    if (result.installed === 0) return failWith(t("infraCatalog.orchestrators.skills.failed"));
    closeDialog();
    const done = t("infraCatalog.orchestrators.skills.done", {
      count: result.installed,
      repo: target.entry.repo.fullName,
    });
    if (result.failed > 0)
      actionToast.success(done, {
        description: t("infraCatalog.orchestrators.skills.someFailed", { count: result.failed }),
      });
    else actionToast.success(done);
  }

  async function confirmAgents(target: ImportTarget) {
    const files = selectedAgentFiles();
    if (files.length === 0) return failWith(t("infraCatalog.orchestrators.agents.noneSelected"));
    try {
      const result = await importRepoAgents(
        {
          fullName: target.entry.repo.fullName,
          ref: target.ref,
          files,
          asTeam: dialog.asTeam && teamLead() !== null,
          teamDescription: target.entry.repo.description ?? target.entry.repo.fullName,
        },
        {
          port: infraCatalogPort(),
          welcomeSupported: true,
          channels: { supported: channels.supported, command: (input) => channels.command(input) },
          sidebar: {
            supported: activeServerSupportsCapability("sidebar-layout"),
            layout: sidebar.sidebarLayout,
            apply: sidebar.applySidebarLayoutAction,
          },
        },
      );
      if (result.agentIds.length === 0)
        return failWith(
          result.limited
            ? t("infraCatalog.orchestrators.agents.limited")
            : t("infraCatalog.orchestrators.agents.failed"),
        );
      closeDialog();
      const notes = [
        result.failed > 0 ? t("infraCatalog.orchestrators.agents.someFailed", { count: result.failed }) : null,
        result.limited ? t("infraCatalog.orchestrators.agents.limited") : null,
        result.failedNames.length > 0
          ? t("infraCatalog.team.partial", {
              created: result.agentIds.length,
              total: result.total,
              names: format.list(result.failedNames),
            })
          : null,
        result.instructionsFailed > 0
          ? t("infraCatalog.team.instructionsFailed", { count: result.instructionsFailed })
          : null,
      ].filter((note) => note !== null);
      const done = t("infraCatalog.orchestrators.agents.done", { count: result.agentIds.length });
      if (notes.length > 0) actionToast.success(done, { description: notes.join(" ") });
      else actionToast.success(done);
      windowPage.showAgents();
      const channelId = result.channelId;
      const firstAgent = result.leadAgentId ?? result.agentIds[0];
      if (channelId) void channels.open(channelId);
      else if (firstAgent) navigation.selectAgent(firstAgent);
    } catch (error) {
      failWith(errorMessage(error, t("infraCatalog.orchestrators.agents.failed")));
    }
  }

  async function confirmClone(target: ImportTarget) {
    const agentId = targetAgentId();
    if (!agentId) return;
    try {
      const result = await infraCatalogPort().githubRepos.download({
        fullName: target.entry.repo.fullName,
        agentId,
        ref: target.ref,
      });
      closeDialog();
      const done = t("infraCatalog.clone.done", { repo: result.fullName, path: result.path });
      if (result.skipped > 0)
        actionToast.success(done, { description: t("infraCatalog.clone.skipped", { count: result.skipped }) });
      else actionToast.success(done);
    } catch (error) {
      failWith(errorMessage(error, t("infraCatalog.clone.failed")));
    }
  }

  function confirmImport() {
    const target = dialog.target;
    if (!target) return;
    failWith("");
    if (dialog.kind === "skill") return confirmSkills(target);
    if (dialog.kind === "agent") return confirmAgents(target);
    if (dialog.kind === "clone") return confirmClone(target);
  }

  const dialogTitle = () => {
    const repo = dialog.target?.entry.repo.fullName ?? "";
    if (dialog.kind === "skill") return t("infraCatalog.orchestrators.skills.title", { repo });
    if (dialog.kind === "agent") return t("infraCatalog.orchestrators.agents.title", { repo });
    return t("infraCatalog.clone.title", { repo });
  };
  const dialogDescription = () => {
    if (dialog.kind === "skill") return t("infraCatalog.orchestrators.skills.description");
    if (dialog.kind === "agent") return t("infraCatalog.orchestrators.agents.description");
    return t("infraCatalog.clone.description");
  };
  const dialogConfirm = () => {
    if (dialog.kind === "skill") return t("infraCatalog.orchestrators.skills.confirm");
    if (dialog.kind === "agent") return t("infraCatalog.orchestrators.agents.confirm");
    return t("infraCatalog.clone.confirm");
  };
  const dialogPending = () => {
    if (dialog.kind === "skill") return t("infraCatalog.orchestrators.skills.installing");
    if (dialog.kind === "agent") return t("infraCatalog.orchestrators.agents.creating");
    return t("infraCatalog.orchestrators.cloning");
  };

  const AgentOptions = () => (
    <For each={agentList()} keyed={(agent) => agent.id}>
      {(agent) => <option value={agent().id}>{agent().name}</option>}
    </For>
  );

  const AgentPicker = () => (
    <Field label={t("infraCatalog.choose.agent")}>
      <NativeSelect
        value={targetAgentId()}
        onChange={(event) => {
          const value = event.currentTarget.value;
          setDialog((draft) => {
            draft.agentId = value;
          });
        }}
      >
        <AgentOptions />
      </NativeSelect>
    </Field>
  );

  const AnalysisView = (analysisProps: { entry: ScoredOrchestratorRepo; analysis: RepoAnalysis }) => {
    const found = () => (analysisProps.analysis.phase === "found" ? analysisProps.analysis : null);
    const limited = () => (analysisProps.analysis.phase === "limited" ? analysisProps.analysis : null);
    const failed = () => (analysisProps.analysis.phase === "failed" ? analysisProps.analysis : null);
    return (
      <div class="infra-orchestrators-analysis">
        <Show when={analysisProps.analysis.phase === "loading"}>
          <p class="infra-catalog-muted" role="status">
            <Spinner />
            {t("infraCatalog.orchestrators.analyzing")}
          </p>
        </Show>
        <Show when={limited()}>
          {(state) => (
            <p class="infra-catalog-muted" role="status">
              {shortTime(state().resetAt)
                ? t("infraCatalog.orchestrators.rateLimitedAt", { time: shortTime(state().resetAt) ?? "" })
                : t("infraCatalog.orchestrators.rateLimited")}
            </p>
          )}
        </Show>
        <Show when={failed()}>
          {(state) => (
            <p class="infra-catalog-muted" role="alert">
              {state().error}
            </p>
          )}
        </Show>
        <Show when={found()}>
          {(state) => {
            const classification = () => state().classification;
            const target = (): ImportTarget => ({
              entry: analysisProps.entry,
              ref: state().ref,
              classification: classification(),
            });
            return (
              <>
                <div class="infra-catalog-chips">
                  <Show when={classification().kinds.includes("skill")}>
                    <Badge variant="info-light">
                      {t("infraCatalog.orchestrators.found.skills", { count: classification().skillFiles.length })}
                    </Badge>
                  </Show>
                  <Show when={classification().kinds.includes("agent")}>
                    <Badge variant="info-light">
                      {t("infraCatalog.orchestrators.found.agents", { count: classification().agentFiles.length })}
                    </Badge>
                  </Show>
                  <Show when={classification().kinds.includes("clone")}>
                    <Badge variant="secondary">
                      {t("infraCatalog.orchestrators.found.clone", { files: classification().sourceFiles })}
                    </Badge>
                  </Show>
                  <Show when={classification().kinds.length === 0}>
                    <span class="infra-catalog-muted">{t("infraCatalog.orchestrators.found.nothing")}</span>
                  </Show>
                </div>
                <Show when={classification().truncated}>
                  <p class="infra-catalog-muted">{t("infraCatalog.orchestrators.found.truncated")}</p>
                </Show>
                <Show when={props.local && agentList().length > 0}>
                  <div class="infra-catalog-repo-actions">
                    <Show when={classification().kinds.includes("skill")}>
                      <Button size="sm" variant="outline" onClick={() => openImport("skill", target())}>
                        <Puzzle aria-hidden="true" />
                        {t("infraCatalog.orchestrators.import.skills")}
                      </Button>
                    </Show>
                    <Show when={classification().kinds.includes("agent")}>
                      <Button size="sm" variant="outline" onClick={() => openImport("agent", target())}>
                        <Bot aria-hidden="true" />
                        {t("infraCatalog.orchestrators.import.agents")}
                      </Button>
                    </Show>
                    <Button size="sm" variant="outline" onClick={() => openImport("clone", target())}>
                      <Download aria-hidden="true" />
                      {t("infraCatalog.repos.clone")}
                    </Button>
                  </div>
                </Show>
              </>
            );
          }}
        </Show>
      </div>
    );
  };

  const RepoCards = (listProps: { entries: readonly ScoredOrchestratorRepo[] }) => (
    <ul class="infra-catalog-repos">
      <For each={listProps.entries} keyed={(entry) => entry.repo.fullName}>
        {(entry) => (
          <li class="infra-catalog-repo infra-orchestrators-repo" data-highlight={entry().highlight ? "" : undefined}>
            <div class="infra-catalog-repo-main">
              <span class="infra-catalog-repo-name">
                {entry().repo.fullName}
                <Badge variant={entry().highlight ? "success-light" : "outline"}>
                  {t("infraCatalog.orchestrators.score", { score: format.number(entry().score) })}
                </Badge>
                <Show when={entry().highlight}>
                  <Badge variant="warning-light">
                    <Crown aria-hidden="true" />
                    {t("infraCatalog.orchestrators.top")}
                  </Badge>
                </Show>
              </span>
              <Show when={entry().repo.description}>
                {(description) => <p class="infra-catalog-muted">{description()}</p>}
              </Show>
              <div class="infra-catalog-repo-meta">
                <span class="infra-catalog-repo-stat">
                  <Star aria-hidden="true" />
                  {t("infraCatalog.repos.stars", { count: entry().repo.stars })}
                </span>
                <Badge variant={entry().licenseWarning ? "warning-light" : "outline"}>
                  <Show when={entry().licenseWarning}>
                    <TriangleAlert aria-hidden="true" />
                  </Show>
                  {entry().repo.license ?? t("infraCatalog.repos.noLicense")}
                </Badge>
                <Show when={pushedDate(entry().repo.pushedAt)}>
                  {(date) => <span>{t("infraCatalog.repos.pushed", { date: date() })}</span>}
                </Show>
                <Show when={entry().stale}>
                  <Badge variant="warning-outline">{t("infraCatalog.orchestrators.stale")}</Badge>
                </Show>
                <Show when={entry().repo.language}>
                  {(language) => <Badge variant="secondary">{language()}</Badge>}
                </Show>
              </div>
              <Show when={entry().repo.topics.length > 0}>
                <div class="infra-catalog-chips">
                  <For each={entry().repo.topics}>{(topic) => <Badge variant="ghost">{topic}</Badge>}</For>
                </div>
              </Show>
              <Show when={search().analyses[entry().repo.fullName]}>
                {(analysis) => <AnalysisView entry={entry()} analysis={analysis()} />}
              </Show>
            </div>
            <div class="infra-catalog-repo-actions">
              <Button variant="ghost" size="sm" onClick={() => void infraCatalogPort().openUrl(entry().repo.url)}>
                <ExternalLink aria-hidden="true" />
                {t("infraCatalog.repos.open")}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={search().analyses[entry().repo.fullName]?.phase === "loading"}
                onClick={() =>
                  void props.controller.analyze(entry(), (error) =>
                    errorMessage(error, t("infraCatalog.orchestrators.analyzeFailed")),
                  )
                }
              >
                <ScanLine aria-hidden="true" />
                {t("infraCatalog.orchestrators.analyze")}
              </Button>
            </div>
          </li>
        )}
      </For>
    </ul>
  );

  return (
    <div class="infra-orchestrators">
      <p class="infra-catalog-muted">{t("infraCatalog.orchestrators.intro")}</p>
      <Show
        when={props.local}
        fallback={
          <p class="infra-catalog-notice" role="status">
            {t("infraCatalog.orchestrators.localOnly")}
          </p>
        }
      >
        <section class="infra-catalog-section" aria-label={t("infraCatalog.orchestrators.presets")}>
          <h3 class="infra-catalog-heading">{t("infraCatalog.orchestrators.presets")}</h3>
          <div class="infra-catalog-chips">
            <For each={ORCHESTRATOR_PRESETS} keyed={(preset) => preset.id}>
              {(preset) => (
                <Button
                  size="sm"
                  variant={search().presets.includes(preset().id) ? "secondary" : "outline"}
                  aria-pressed={search().presets.includes(preset().id) ? "true" : "false"}
                  onClick={() => props.controller.togglePreset(preset().id)}
                >
                  {t(preset().labelKey)}
                </Button>
              )}
            </For>
          </div>
          <div class="infra-orchestrators-search">
            <Field label={t("infraCatalog.orchestrators.extra")} class="infra-catalog-goal">
              <Input
                value={search().extra}
                maxlength={GITHUB_REPO_LIMITS.query - 40}
                placeholder={t("infraCatalog.orchestrators.extraPlaceholder")}
                onValueChange={(value) => props.controller.setExtra(value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && canSearch()) void props.controller.search();
                }}
              />
            </Field>
            <Button disabled={!canSearch()} onClick={() => void props.controller.search()}>
              <Search aria-hidden="true" />
              {t("infraCatalog.orchestrators.search")}
            </Button>
          </div>
        </section>

        <Show when={search().phase === "searching"}>
          <p class="infra-catalog-muted" role="status">
            <Spinner />
            {t("infraCatalog.orchestrators.searching", { done: search().done, total: search().total })}
          </p>
        </Show>
        <Show when={search().limited}>
          <p class="infra-catalog-notice" role="status">
            {shortTime(search().limitedAt)
              ? t("infraCatalog.orchestrators.rateLimitedAt", { time: shortTime(search().limitedAt) ?? "" })
              : t("infraCatalog.orchestrators.rateLimited")}
          </p>
        </Show>
        <Show when={search().unauthenticated}>
          <p class="infra-catalog-muted">{t("infraCatalog.orchestrators.connectHint")}</p>
        </Show>
        <Show when={search().failed > 0}>
          <p class="infra-catalog-muted" role="alert">
            {t("infraCatalog.orchestrators.failed", { count: search().failed })}
          </p>
        </Show>
        <Show when={search().phase === "done" && search().repos.length === 0 && search().lists.length === 0}>
          <p class="infra-catalog-muted">{t("infraCatalog.orchestrators.empty")}</p>
        </Show>
        <Show when={search().repos.length > 0}>
          <section class="infra-catalog-section" aria-label={t("infraCatalog.orchestrators.resultsLabel")}>
            <h3 class="infra-catalog-heading">
              <UsersRound aria-hidden="true" />
              {t("infraCatalog.orchestrators.results", { count: search().repos.length })}
            </h3>
            <RepoCards entries={search().repos} />
          </section>
        </Show>
        <Show when={search().lists.length > 0}>
          <section class="infra-catalog-section" aria-label={t("infraCatalog.orchestrators.lists")}>
            <h3 class="infra-catalog-heading">{t("infraCatalog.orchestrators.lists")}</h3>
            <p class="infra-catalog-muted">{t("infraCatalog.orchestrators.listsHint")}</p>
            <RepoCards entries={search().lists} />
          </section>
        </Show>
      </Show>

      <ConfirmDialog
        open={dialog.kind !== null && dialog.target !== null}
        tone="default"
        icon={dialog.kind === "agent" ? <Bot /> : dialog.kind === "skill" ? <Puzzle /> : <Download />}
        title={dialogTitle()}
        description={dialogDescription()}
        confirmLabel={dialogConfirm()}
        pendingLabel={dialogPending()}
        error={dialog.error || undefined}
        onCancel={closeDialog}
        onConfirm={confirmImport}
      >
        <div class="infra-orchestrators-dialog">
          <Show when={dialog.kind !== "agent"}>
            <AgentPicker />
          </Show>
          <Show when={dialog.kind === "skill" && dialog.skills.phase === "loading"}>
            <p class="infra-catalog-muted" role="status">
              <Spinner />
              {t("infraCatalog.orchestrators.skills.loading")}
            </p>
          </Show>
          <Show when={dialog.kind === "skill" && dialog.skills.phase === "found" ? dialog.skills.source : null}>
            {(source) => (
              <ul class="infra-orchestrators-pick">
                <For each={source().skills} keyed={(skill) => skill.id}>
                  {(skill) => (
                    <li>
                      <label class="infra-orchestrators-pick-row" for={`orchestrator-skill-${skill().id}`}>
                        <Checkbox
                          id={`orchestrator-skill-${skill().id}`}
                          checked={dialog.skillIds.includes(skill().id)}
                          onChange={(event) => toggleSkill(skill().id, event.currentTarget.checked)}
                        />
                        <span class="infra-orchestrators-pick-text">
                          <span class="infra-catalog-repo-name">{skill().name}</span>
                          <span class="infra-catalog-muted">{skill().description}</span>
                        </span>
                      </label>
                    </li>
                  )}
                </For>
              </ul>
            )}
          </Show>
          <Show when={dialog.kind === "agent" ? dialog.target : null}>
            {(target) => (
              <>
                <p class="infra-catalog-muted">
                  {t("infraCatalog.orchestrators.agents.limit", { limit: AGENT_IMPORT_LIMIT })}
                </p>
                <ul class="infra-orchestrators-pick">
                  <For each={target().classification.agentFiles} keyed={(file) => file.path}>
                    {(file) => (
                      <li>
                        <label class="infra-orchestrators-pick-row" for={`orchestrator-agent-${file().path}`}>
                          <Checkbox
                            id={`orchestrator-agent-${file().path}`}
                            checked={dialog.agentPaths.includes(file().path)}
                            onChange={(event) => toggleAgentFile(file().path, event.currentTarget.checked)}
                          />
                          <span class="infra-orchestrators-pick-text">
                            <span class="infra-catalog-repo-name">
                              {file().name}
                              <Show when={file().lead}>
                                <Badge variant="warning-light">{t("infraCatalog.team.lead")}</Badge>
                              </Show>
                            </span>
                            <span class="infra-catalog-muted">{file().path}</span>
                          </span>
                        </label>
                      </li>
                    )}
                  </For>
                </ul>
                <Show when={teamLead()}>
                  {(lead) => (
                    <label class="infra-orchestrators-pick-row" for="orchestrator-as-team">
                      <Checkbox
                        id="orchestrator-as-team"
                        checked={dialog.asTeam}
                        onChange={(event) => {
                          const checked = event.currentTarget.checked;
                          setDialog((draft) => {
                            draft.asTeam = checked;
                          });
                        }}
                      />
                      <span>{t("infraCatalog.orchestrators.agents.asTeam", { lead: lead().name })}</span>
                    </label>
                  )}
                </Show>
              </>
            )}
          </Show>
        </div>
      </ConfirmDialog>
    </div>
  );
}
