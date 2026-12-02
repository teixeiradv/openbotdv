import type { GitHubRepoSearchSort } from "@openbot/contracts/ipc";
import {
  Alert,
  AlertActions,
  AlertContent,
  AlertDescription,
  Button,
  Input,
  NativeSelect,
  RefreshCw,
  Search,
  Skeleton,
  Spinner,
  Text,
} from "@openbot/ui";
import { useText } from "@openbot/ui/text";
import { createMemo, For, Show } from "solid-js";
import { InfraRepoList, type RepoImportRequest } from "./InfraRepoList";
import { liveRepoRow, type RepoActions } from "./infra-repo-actions";
import type { RepoSearch } from "./infra-repo-search";

const SKELETON_ROWS = [0, 1, 2, 3];

export function InfraSearchField(props: {
  value: string;
  label: string;
  placeholder: string;
  onInput: (value: string) => void;
  onSubmit?: () => void;
}) {
  return (
    <label class="search-field infra-search-field">
      <Search aria-hidden="true" />
      <Input
        type="search"
        aria-label={props.label}
        placeholder={props.placeholder}
        value={props.value}
        onInput={(event) => props.onInput(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") props.onSubmit?.();
        }}
      />
    </label>
  );
}

export function InfraSortSelect(props: {
  value: GitHubRepoSearchSort;
  onChange: (sort: GitHubRepoSearchSort) => void;
}) {
  const { t } = useText();
  return (
    <NativeSelect
      class="infra-sort-select"
      aria-label={t("infraCatalog.search.sort")}
      value={props.value}
      onChange={(event) => {
        const value = event.currentTarget.value;
        if (value === "stars" || value === "updated" || value === "best-match") props.onChange(value);
      }}
    >
      <option value="stars">{t("infraCatalog.search.sortStars")}</option>
      <option value="updated">{t("infraCatalog.search.sortUpdated")}</option>
      <option value="best-match">{t("infraCatalog.search.sortBest")}</option>
    </NativeSelect>
  );
}

export function InfraSearchResults(props: {
  search: RepoSearch;
  label: string;
  actions: RepoActions;
  canAct: boolean;
  onImport: (request: RepoImportRequest) => void;
}) {
  const { t, format } = useText();
  const state = () => props.search.state;
  const rows = createMemo(() => state().repos.map(liveRepoRow));
  const limitedText = () => {
    const reset = state().resetAt ? Date.parse(state().resetAt ?? "") : Number.NaN;
    return Number.isNaN(reset)
      ? t("infraCatalog.repos.rateLimited")
      : t("infraCatalog.repos.rateLimitedAt", { time: format.date(reset, { timeStyle: "short" }) });
  };
  return (
    <div class="infra-results">
      <Show when={state().phase === "loading"}>
        <div class="infra-skeletons" role="status" aria-label={t("infraCatalog.repos.refreshing")}>
          <For each={SKELETON_ROWS}>{() => <Skeleton class="infra-skeleton-row" />}</For>
        </div>
      </Show>
      <Show when={state().phase === "limited"}>
        <Alert tone="warning" report={false} role="status">
          <AlertContent>
            <AlertDescription>{limitedText()}</AlertDescription>
          </AlertContent>
          <AlertActions>
            <Button size="sm" variant="outline" onClick={() => props.search.retry()}>
              <RefreshCw aria-hidden="true" />
              {t("common.retry")}
            </Button>
          </AlertActions>
        </Alert>
      </Show>
      <Show when={state().phase === "failed"}>
        <Alert tone="danger" report={false} role="alert">
          <AlertContent>
            <AlertDescription>{state().error ?? t("infraCatalog.repos.searchFailed")}</AlertDescription>
          </AlertContent>
          <AlertActions>
            <Button size="sm" variant="outline" onClick={() => props.search.retry()}>
              <RefreshCw aria-hidden="true" />
              {t("common.retry")}
            </Button>
          </AlertActions>
        </Alert>
      </Show>
      <Show when={state().phase === "ready"}>
        <Show
          when={rows().length > 0}
          fallback={
            <div class="infra-empty">
              <Text tone="muted" variant="body-sm">
                {t("infraCatalog.search.empty")}
              </Text>
            </div>
          }
        >
          <Text tone="muted" variant="caption" class="infra-results-count">
            {t("infraCatalog.search.count", { count: state().total, shown: format.number(rows().length) })}
          </Text>
          <InfraRepoList
            rows={rows()}
            label={props.label}
            actions={props.actions}
            canAct={props.canAct}
            onImport={props.onImport}
          />
          <Show when={state().hasMore || state().loadingMore}>
            <Button
              class="infra-load-more"
              variant="outline"
              size="sm"
              disabled={state().loadingMore}
              onClick={() => props.search.loadMore()}
            >
              <Show when={state().loadingMore}>
                <Spinner />
              </Show>
              {t("infraCatalog.search.loadMore")}
            </Button>
          </Show>
          <Show when={state().error}>
            {(error) => (
              <Text tone="danger" variant="body-sm" role="alert">
                {error()}
              </Text>
            )}
          </Show>
        </Show>
      </Show>
      <Show when={state().authenticated === false && state().phase !== "idle"}>
        <Text tone="muted" variant="caption">
          {t("infraCatalog.search.anonymous")}
        </Text>
      </Show>
    </div>
  );
}
