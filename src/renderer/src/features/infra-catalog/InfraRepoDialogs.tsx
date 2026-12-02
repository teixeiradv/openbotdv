import type { GitHubRepoDownloadPhase, GithubSkillSource } from "@openbot/contracts/ipc";
import {
  Badge,
  Bot,
  Checkbox,
  ConfirmDialog,
  Download,
  Field,
  NativeSelect,
  Progress,
  Puzzle,
  Spinner,
  Text,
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
import type { RepoImportRequest } from "./InfraRepoList";
import { infraCatalogPort } from "./infra-catalog-port";
import type { RepoAgentFile } from "./infra-orchestrator-classify";
import {
  AGENT_IMPORT_LIMIT,
  defaultAgentPick,
  importRepoAgents,
  installRepoSkills,
  readRepoSkills,
} from "./infra-orchestrator-import";
import type { RepoActions } from "./infra-repo-actions";

const PHASE_LABEL = {
  starting: "infraCatalog.clone.phase.starting",
  downloading: "infraCatalog.clone.phase.downloading",
  extracting: "infraCatalog.clone.phase.extracting",
  finishing: "infraCatalog.clone.phase.finishing",
} as const;

function phaseLabelKey(phase: GitHubRepoDownloadPhase) {
  return PHASE_LABEL[phase];
}

export function AgentPicker(props: { value: string; onChange: (agentId: string) => void; label: string }) {
  const { agentList } = useAgents();
  return (
    <Field label={props.label}>
      <NativeSelect value={props.value} onChange={(event) => props.onChange(event.currentTarget.value)}>
        <For each={agentList()} keyed={(agent) => agent.id}>
          {(agent) => <option value={agent().id}>{agent().name}</option>}
        </For>
      </NativeSelect>
    </Field>
  );
}

export function useDefaultAgentId() {
  const { agentList, activeAgentId } = useAgents();
  return (chosen: string) => {
    const agents = agentList();
    if (agents.some((agent) => agent.id === chosen)) return chosen;
    return agents.find((agent) => agent.id === activeAgentId())?.id ?? agents[0]?.id ?? "";
  };
}

export function CloneDialog(props: { actions: RepoActions }) {
  const { t, format, errorMessage } = useText();
  const pick = useDefaultAgentId();
  const clone = () => props.actions.clone;
  const running = () => clone().operationId !== null;
  const agentId = () => pick(clone().agentId);
  const progress = () => clone().progress;

  async function confirm() {
    const outcome = await props.actions.runClone(agentId(), (error) =>
      errorMessage(error, t("infraCatalog.clone.failed")),
    );
    if (outcome.kind === "cancelled") actionToast.warning(t("infraCatalog.clone.cancelled"));
    if (outcome.kind !== "done") return;
    const result = outcome.result;
    const done = t("infraCatalog.clone.done", { repo: result.fullName, path: result.path });
    const details = [
      t("infraCatalog.clone.files", { count: result.files }),
      result.skipped > 0 ? t("infraCatalog.clone.skipped", { count: result.skipped }) : null,
    ].filter((detail) => detail !== null);
    actionToast.success(done, { description: details.join(" ") });
  }

  return (
    <ConfirmDialog
      open={clone().repo !== null}
      tone="default"
      icon={<Download />}
      title={t("infraCatalog.clone.title", { repo: clone().repo?.fullName ?? "" })}
      description={t("infraCatalog.clone.description")}
      confirmLabel={t("infraCatalog.clone.confirm")}
      pendingLabel={t("infraCatalog.orchestrators.cloning")}
      cancelLabel={running() ? t("infraCatalog.clone.cancel") : undefined}
      dismissWhilePending
      pending={running()}
      error={clone().error ?? undefined}
      onCancel={() => props.actions.closeClone()}
      onConfirm={confirm}
    >
      <div class="infra-dialog-body">
        <AgentPicker
          label={t("infraCatalog.clone.agent")}
          value={agentId()}
          onChange={(value) => props.actions.setCloneAgent(value)}
        />
        <Show when={progress()}>
          {(step) => (
            <div class="infra-clone-progress" role="status">
              <Text variant="body-sm" tone="secondary" class="infra-inline-status">
                {t(phaseLabelKey(step().phase))}
                <Show when={step().percent !== null}>{` ${format.number(step().percent ?? 0)}%`}</Show>
              </Text>
              <Progress
                value={step().percent ?? 0}
                indeterminate={step().percent === null}
                aria-label={t(phaseLabelKey(step().phase))}
              />
            </div>
          )}
        </Show>
      </div>
    </ConfirmDialog>
  );
}

type SkillsRead = { phase: "loading" } | { phase: "found"; source: GithubSkillSource } | { phase: "failed" };

interface ImportState {
  request: RepoImportRequest | null;
  agentId: string;
  skills: SkillsRead;
  skillIds: string[];
  agentPaths: string[];
  asTeam: boolean;
  error: string | null;
}

export function createImportDialog() {
  const [state, setState] = createStore<ImportState>({
    request: null,
    agentId: "",
    skills: { phase: "loading" },
    skillIds: [],
    agentPaths: [],
    asTeam: false,
    error: null,
  });
  return { state, setState };
}

export type ImportDialogState = ReturnType<typeof createImportDialog>;

export function openImport(
  dialog: ImportDialogState,
  request: RepoImportRequest,
  readFailed: (error: unknown) => string,
) {
  const picked = request.kind === "agent" ? defaultAgentPick(request.classification.agentFiles) : [];
  dialog.setState((draft) => {
    draft.request = request;
    draft.error = null;
    draft.skillIds = [];
    draft.skills = { phase: "loading" };
    draft.agentPaths = picked;
    draft.asTeam = request.classification.agentFiles.some((file) => file.lead && picked.includes(file.path));
  });
  if (request.kind !== "skill") return;
  const fullName = request.row.fullName;
  readRepoSkills(infraCatalogPort(), fullName).then(
    (source) => {
      if (dialog.state.request?.row.fullName !== fullName) return;
      dialog.setState((draft) => {
        draft.skills = { phase: "found", source };
        draft.skillIds = source.skills.map((skill) => skill.id);
      });
    },
    (error: unknown) => {
      if (dialog.state.request?.row.fullName !== fullName) return;
      const message = readFailed(error);
      dialog.setState((draft) => {
        draft.skills = { phase: "failed" };
        draft.error = message;
      });
    },
  );
}

export function ImportDialog(props: { dialog: ImportDialogState }) {
  const { t, format, errorMessage } = useText();
  const windowPage = useWindowPage();
  const navigation = useNavigation();
  const channels = useChannels();
  const sidebar = useSidebar();
  const { activeServerSupportsCapability } = useServers();
  const pick = useDefaultAgentId();
  const state = () => props.dialog.state;
  const setState = props.dialog.setState;
  const kind = () => state().request?.kind ?? null;
  const agentId = () => pick(state().agentId);
  const selectedAgentFiles = createMemo<RepoAgentFile[]>(() => {
    const request = state().request;
    if (!request) return [];
    return request.classification.agentFiles.filter((file) => state().agentPaths.includes(file.path));
  });
  const teamLead = createMemo(() => selectedAgentFiles().find((file) => file.lead) ?? null);
  const skillSource = () => {
    const skills = state().skills;
    return skills.phase === "found" ? skills.source : null;
  };

  function close() {
    setState((draft) => {
      draft.request = null;
      draft.error = null;
    });
  }

  function failWith(error: string) {
    setState((draft) => {
      draft.error = error;
    });
  }

  async function confirmSkills(request: RepoImportRequest) {
    const target = agentId();
    if (!target || state().skills.phase !== "found") return;
    if (state().skillIds.length === 0) return failWith(t("infraCatalog.orchestrators.skills.noneSelected"));
    const result = await installRepoSkills(infraCatalogPort(), target, state().skillIds);
    if (result.installed === 0) return failWith(t("infraCatalog.orchestrators.skills.failed"));
    close();
    const done = t("infraCatalog.orchestrators.skills.done", { count: result.installed, repo: request.row.fullName });
    if (result.failed > 0)
      actionToast.warning(done, {
        description: t("infraCatalog.orchestrators.skills.someFailed", { count: result.failed }),
      });
    else actionToast.success(done);
  }

  async function confirmAgents(request: RepoImportRequest) {
    const files = selectedAgentFiles();
    if (files.length === 0) return failWith(t("infraCatalog.orchestrators.agents.noneSelected"));
    try {
      const result = await importRepoAgents(
        {
          fullName: request.row.fullName,
          ref: request.ref,
          files,
          asTeam: state().asTeam && teamLead() !== null,
          teamDescription: request.row.description ?? request.row.fullName,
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
      close();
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
      if (notes.length > 0) actionToast.warning(done, { description: notes.join(" ") });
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

  function confirm() {
    const request = state().request;
    if (!request) return;
    failWith("");
    return request.kind === "skill" ? confirmSkills(request) : confirmAgents(request);
  }

  return (
    <ConfirmDialog
      open={state().request !== null}
      tone="default"
      icon={kind() === "agent" ? <Bot /> : <Puzzle />}
      title={
        kind() === "agent"
          ? t("infraCatalog.orchestrators.agents.title", { repo: state().request?.row.fullName ?? "" })
          : t("infraCatalog.orchestrators.skills.title", { repo: state().request?.row.fullName ?? "" })
      }
      description={
        kind() === "agent"
          ? t("infraCatalog.orchestrators.agents.description")
          : t("infraCatalog.orchestrators.skills.description")
      }
      confirmLabel={
        kind() === "agent"
          ? t("infraCatalog.orchestrators.agents.confirm")
          : t("infraCatalog.orchestrators.skills.confirm")
      }
      pendingLabel={
        kind() === "agent"
          ? t("infraCatalog.orchestrators.agents.creating")
          : t("infraCatalog.orchestrators.skills.installing")
      }
      error={state().error || undefined}
      onCancel={close}
      onConfirm={confirm}
    >
      <div class="infra-dialog-body">
        <Show when={kind() === "skill"}>
          <AgentPicker
            label={t("infraCatalog.choose.agent")}
            value={agentId()}
            onChange={(value) =>
              setState((draft) => {
                draft.agentId = value;
              })
            }
          />
        </Show>
        <Show when={kind() === "skill" && state().skills.phase === "loading"}>
          <Text tone="muted" variant="body-sm" role="status" class="infra-inline-status">
            <Spinner />
            {t("infraCatalog.orchestrators.skills.loading")}
          </Text>
        </Show>
        <Show when={kind() === "skill" ? skillSource() : null}>
          {(source) => (
            <ul class="infra-pick-list">
              <For each={source().skills} keyed={(skill) => skill.id}>
                {(skill) => (
                  <li>
                    <label class="infra-pick-row" for={`infra-skill-${skill().id}`}>
                      <Checkbox
                        id={`infra-skill-${skill().id}`}
                        checked={state().skillIds.includes(skill().id)}
                        onChange={(event) => {
                          const checked = event.currentTarget.checked;
                          const id = skill().id;
                          setState((draft) => {
                            draft.skillIds = checked
                              ? [...draft.skillIds.filter((current) => current !== id), id]
                              : draft.skillIds.filter((current) => current !== id);
                          });
                        }}
                      />
                      <span class="infra-pick-text">
                        <Text variant="label">{skill().name}</Text>
                        <Text variant="body-sm" tone="muted">
                          {skill().description}
                        </Text>
                      </span>
                    </label>
                  </li>
                )}
              </For>
            </ul>
          )}
        </Show>
        <Show when={kind() === "agent" ? state().request : null}>
          {(request) => (
            <>
              <Text variant="body-sm" tone="muted">
                {t("infraCatalog.orchestrators.agents.limit", { limit: AGENT_IMPORT_LIMIT })}
              </Text>
              <ul class="infra-pick-list">
                <For each={request().classification.agentFiles} keyed={(file) => file.path}>
                  {(file) => (
                    <li>
                      <label class="infra-pick-row" for={`infra-agent-${file().path}`}>
                        <Checkbox
                          id={`infra-agent-${file().path}`}
                          checked={state().agentPaths.includes(file().path)}
                          onChange={(event) => {
                            const checked = event.currentTarget.checked;
                            const path = file().path;
                            setState((draft) => {
                              if (!checked) draft.agentPaths = draft.agentPaths.filter((current) => current !== path);
                              else if (!draft.agentPaths.includes(path) && draft.agentPaths.length < AGENT_IMPORT_LIMIT)
                                draft.agentPaths = [...draft.agentPaths, path];
                            });
                          }}
                        />
                        <span class="infra-pick-text">
                          <Text variant="label" class="infra-inline-status">
                            {file().name}
                            <Show when={file().lead}>
                              <Badge variant="warning-light">{t("infraCatalog.team.lead")}</Badge>
                            </Show>
                          </Text>
                          <Text variant="caption" tone="muted">
                            {file().path}
                          </Text>
                        </span>
                      </label>
                    </li>
                  )}
                </For>
              </ul>
              <Show when={teamLead()}>
                {(lead) => (
                  <label class="infra-pick-row" for="infra-import-as-team">
                    <Checkbox
                      id="infra-import-as-team"
                      checked={state().asTeam}
                      onChange={(event) => {
                        const checked = event.currentTarget.checked;
                        setState((draft) => {
                          draft.asTeam = checked;
                        });
                      }}
                    />
                    <Text variant="body-sm">
                      {t("infraCatalog.orchestrators.agents.asTeam", { lead: lead().name })}
                    </Text>
                  </label>
                )}
              </Show>
            </>
          )}
        </Show>
      </div>
    </ConfirmDialog>
  );
}
