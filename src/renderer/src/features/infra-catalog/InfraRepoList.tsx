import {
  Badge,
  Bot,
  Button,
  Download,
  ExternalLink,
  IconButton,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
  Puzzle,
  ScanLine,
  Spinner,
  Star,
  Text,
} from "@openbot/ui";
import { useText } from "@openbot/ui/text";
import { For, Show } from "solid-js";
import { infraCatalogPort } from "./infra-catalog-port";
import type { RepoClassification } from "./infra-orchestrator-classify";
import type { RepoActions, RepoAnalysis, RepoRow } from "./infra-repo-actions";
import { isStaleRepo } from "./infra-repo-search";

export type RepoImportKind = "skill" | "agent";

export interface RepoImportRequest {
  kind: RepoImportKind;
  row: RepoRow;
  ref: string;
  classification: RepoClassification;
}

function AnalysisLine(props: {
  row: RepoRow;
  analysis: RepoAnalysis;
  canAct: boolean;
  actions: RepoActions;
  onImport: (request: RepoImportRequest) => void;
}) {
  const { t, format } = useText();
  const found = () => (props.analysis.phase === "found" ? props.analysis : null);
  const message = () => {
    const analysis = props.analysis;
    if (analysis.phase === "failed") return analysis.error;
    if (analysis.phase !== "limited") return null;
    const time = analysis.resetAt ? Date.parse(analysis.resetAt) : Number.NaN;
    return Number.isNaN(time)
      ? t("infraCatalog.repos.rateLimited")
      : t("infraCatalog.repos.rateLimitedAt", { time: format.date(time, { timeStyle: "short" }) });
  };
  return (
    <div class="infra-repo-analysis">
      <Show when={props.analysis.phase === "loading"}>
        <Text tone="muted" variant="body-sm" role="status" class="infra-inline-status">
          <Spinner />
          {t("infraCatalog.orchestrators.analyzing")}
        </Text>
      </Show>
      <Show when={message()}>
        {(text) => (
          <Text tone="muted" variant="body-sm" role="status">
            {text()}
          </Text>
        )}
      </Show>
      <Show when={found()}>
        {(state) => {
          const kinds = () => state().classification.kinds;
          return (
            <>
              <div class="infra-chip-row">
                <Show when={kinds().includes("skill")}>
                  <Badge variant="info-light">
                    {t("infraCatalog.orchestrators.found.skills", {
                      count: state().classification.skillFiles.length,
                    })}
                  </Badge>
                </Show>
                <Show when={kinds().includes("agent")}>
                  <Badge variant="info-light">
                    {t("infraCatalog.orchestrators.found.agents", {
                      count: state().classification.agentFiles.length,
                    })}
                  </Badge>
                </Show>
                <Show when={kinds().includes("clone")}>
                  <Badge variant="secondary">
                    {t("infraCatalog.orchestrators.found.clone", { files: state().classification.sourceFiles })}
                  </Badge>
                </Show>
                <Show when={!kinds().includes("skill") && !kinds().includes("agent")}>
                  <Text tone="muted" variant="body-sm">
                    {t("infraCatalog.orchestrators.found.nothing")}
                  </Text>
                </Show>
              </div>
              <Show when={props.canAct && (kinds().includes("skill") || kinds().includes("agent"))}>
                <div class="infra-chip-row">
                  <Show when={kinds().includes("skill")}>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        props.onImport({
                          kind: "skill",
                          row: props.row,
                          ref: state().ref,
                          classification: state().classification,
                        })
                      }
                    >
                      <Puzzle aria-hidden="true" />
                      {t("infraCatalog.orchestrators.import.skills")}
                    </Button>
                  </Show>
                  <Show when={kinds().includes("agent")}>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        props.onImport({
                          kind: "agent",
                          row: props.row,
                          ref: state().ref,
                          classification: state().classification,
                        })
                      }
                    >
                      <Bot aria-hidden="true" />
                      {t("infraCatalog.orchestrators.import.agents")}
                    </Button>
                  </Show>
                </div>
              </Show>
            </>
          );
        }}
      </Show>
    </div>
  );
}

export function InfraRepoList(props: {
  rows: readonly RepoRow[];
  label: string;
  actions: RepoActions;
  canAct: boolean;
  onImport: (request: RepoImportRequest) => void;
}) {
  const { t, format, errorMessage } = useText();
  const updated = (pushedAt: string | null) => {
    if (!pushedAt) return null;
    const time = Date.parse(pushedAt);
    return Number.isNaN(time) ? null : format.date(time, { dateStyle: "medium" });
  };
  return (
    <ItemGroup class="infra-repo-list" aria-label={props.label}>
      <For each={props.rows} keyed={(row) => row.fullName}>
        {(row) => {
          const analysis = () => props.actions.analyses[row().fullName];
          const analysisRef = () => {
            const current = analysis();
            return current?.phase === "found" ? current.ref : row().defaultBranch;
          };
          return (
            <div class="infra-repo">
              <Item size="default" class="infra-repo-item">
                <ItemContent>
                  <ItemTitle class="infra-repo-name">{row().fullName}</ItemTitle>
                  <Show when={row().description}>
                    {(description) => <ItemDescription class="infra-repo-description">{description()}</ItemDescription>}
                  </Show>
                  <div class="infra-repo-meta">
                    <span class="infra-repo-stat">
                      <Star aria-hidden="true" />
                      {format.number(row().stars)}
                    </span>
                    <Show when={updated(row().pushedAt)}>
                      {(date) => <span>{t("infraCatalog.repos.pushed", { date: date() })}</span>}
                    </Show>
                    <Show when={row().language}>{(language) => <Badge variant="secondary">{language()}</Badge>}</Show>
                    <Show when={row().stack}>{(stack) => <Badge variant="secondary">{stack()}</Badge>}</Show>
                    <Badge variant={row().license ? "outline" : "warning-outline"}>
                      {row().license ?? t("infraCatalog.repos.noLicense")}
                    </Badge>
                    <Show when={isStaleRepo(row().pushedAt)}>
                      <Badge variant="warning-outline">{t("infraCatalog.orchestrators.stale")}</Badge>
                    </Show>
                  </div>
                </ItemContent>
                <ItemActions class="infra-repo-actions">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={analysis()?.phase === "loading" || analysis()?.phase === "found"}
                    onClick={() =>
                      void props.actions.analyze(row(), (error) =>
                        errorMessage(error, t("infraCatalog.orchestrators.analyzeFailed")),
                      )
                    }
                  >
                    <ScanLine aria-hidden="true" />
                    {t("infraCatalog.orchestrators.analyze")}
                  </Button>
                  <Show when={props.canAct}>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={props.actions.clone.operationId !== null}
                      onClick={() => props.actions.openClone(row(), analysisRef())}
                    >
                      <Download aria-hidden="true" />
                      {t("infraCatalog.repos.clone")}
                    </Button>
                  </Show>
                  <IconButton
                    size="icon-sm"
                    variant="ghost"
                    label={t("infraCatalog.repos.open")}
                    onClick={() => void infraCatalogPort().openUrl(row().url)}
                  >
                    <ExternalLink />
                  </IconButton>
                </ItemActions>
              </Item>
              <Show when={analysis()}>
                {(current) => (
                  <AnalysisLine
                    row={row()}
                    analysis={current()}
                    canAct={props.canAct}
                    actions={props.actions}
                    onImport={props.onImport}
                  />
                )}
              </Show>
            </div>
          );
        }}
      </For>
    </ItemGroup>
  );
}
