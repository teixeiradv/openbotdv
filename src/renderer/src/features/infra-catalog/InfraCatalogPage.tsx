import {
  Alert,
  AlertActions,
  AlertContent,
  AlertDescription,
  Button,
  Heading,
  Skeleton,
  SlidingTabs,
  Text,
  X,
} from "@openbot/ui";
import { PageHeader } from "@openbot/ui/features/window/PageHeader";
import { useText } from "@openbot/ui/text";
import { createSignal, For, onSettled, Show } from "solid-js";
import { useServers } from "../servers/servers-context";
import { useUsage } from "../usage/usage-context";
import { createPageHeaderFrame } from "../window/page-header-frame";
import { InfraOrchestratorsPanel } from "./InfraOrchestratorsPanel";
import { CloneDialog, createImportDialog, ImportDialog, openImport } from "./InfraRepoDialogs";
import type { RepoImportRequest } from "./InfraRepoList";
import { InfraSearchField, InfraSearchResults } from "./InfraSearchResults";
import { InfraTypeDetail } from "./InfraTypeDetail";
import { createInfraCatalogController } from "./infra-catalog-controller";
import { infraCatalogPort } from "./infra-catalog-port";
import { createOrchestratorController } from "./infra-orchestrator-controller";
import { createRepoActions } from "./infra-repo-actions";
import { liveQuery } from "./infra-repo-search";

const NAV_SKELETON = [0, 1, 2, 3, 4, 5];

export function InfraCatalogPage() {
  const { t, errorMessage } = useText();
  const usage = useUsage();
  const { activeServer } = useServers();
  const searchError = (error: unknown) => errorMessage(error, t("infraCatalog.repos.searchFailed"));
  const catalog = createInfraCatalogController(infraCatalogPort, searchError);
  const orchestrators = createOrchestratorController(infraCatalogPort, searchError);
  const actions = createRepoActions(infraCatalogPort);
  const importDialog = createImportDialog();
  const headerFrame = createPageHeaderFrame();
  const [freeText, setFreeText] = createSignal("");
  const local = () => activeServer()?.kind !== "remote";
  const onImport = (request: RepoImportRequest) =>
    openImport(importDialog, request, (error) =>
      errorMessage(error, t("infraCatalog.orchestrators.skills.readFailed")),
    );

  onSettled(() => {
    void catalog.load();
    if (usage.state.infraTab === "orchestrators") orchestrators.start();
    return () => {
      catalog.dispose();
      orchestrators.dispose();
      actions.dispose();
    };
  });

  function searchFree(text: string, immediate: boolean) {
    setFreeText(text);
    if (immediate) catalog.freeSearch.run(liveQuery(text));
    else catalog.freeSearch.schedule(liveQuery(text));
  }

  return (
    <section class="infra-page" aria-label={t("infraCatalog.label")}>
      <PageHeader
        class="infra-page-header"
        title={t("infraCatalog.title")}
        onBack={usage.closeUsage}
        frame={headerFrame()}
      />
      <div class="infra-toolbar">
        <SlidingTabs.Root
          value={usage.state.infraTab}
          onChange={(value) => {
            if (value !== "catalog" && value !== "orchestrators") return;
            usage.setInfraTab(value);
            if (value === "orchestrators") orchestrators.start();
          }}
        >
          <SlidingTabs.List aria-label={t("infraCatalog.tab.label")}>
            <SlidingTabs.Trigger value="catalog">{t("infraCatalog.tab.catalog")}</SlidingTabs.Trigger>
            <SlidingTabs.Trigger value="orchestrators">{t("infraCatalog.tab.orchestrators")}</SlidingTabs.Trigger>
          </SlidingTabs.List>
        </SlidingTabs.Root>
        <Show when={usage.state.infraTab === "catalog"}>
          <InfraSearchField
            value={freeText()}
            label={t("infraCatalog.search.label")}
            placeholder={t("infraCatalog.search.placeholder")}
            onInput={(value) => searchFree(value, false)}
            onSubmit={() => searchFree(freeText(), true)}
          />
        </Show>
      </div>

      <Show when={usage.state.infraTab === "orchestrators"}>
        <div class="infra-scroll">
          <div class="infra-content">
            <InfraOrchestratorsPanel controller={orchestrators} actions={actions} local={local()} onImport={onImport} />
          </div>
        </div>
      </Show>

      <Show when={usage.state.infraTab === "catalog"}>
        <div class="infra-layout">
          <nav class="infra-nav" aria-label={t("infraCatalog.types")}>
            <Text as="p" variant="label-sm" tone="muted" class="infra-nav-title">
              {t("infraCatalog.nav.title")}
            </Text>
            <Show when={catalog.state.phase === "loading"}>
              <For each={NAV_SKELETON}>{() => <Skeleton class="infra-nav-skeleton" />}</For>
            </Show>
            <Show when={catalog.state.catalog}>
              {(data) => (
                <ul class="infra-nav-list">
                  <For each={data().types} keyed={(type) => type.id}>
                    {(type) => (
                      <li>
                        <Button
                          variant="ghost"
                          class="infra-nav-item"
                          aria-current={
                            !freeText().trim() && catalog.state.selectedId === type().id ? "page" : undefined
                          }
                          onClick={() => {
                            if (freeText()) searchFree("", true);
                            catalog.select(type().id);
                          }}
                        >
                          <span class="infra-nav-name">{type().name}</span>
                        </Button>
                      </li>
                    )}
                  </For>
                </ul>
              )}
            </Show>
          </nav>
          <div class="infra-scroll">
            <div class="infra-content">
              <Show when={catalog.state.phase === "failed"}>
                <Alert tone="danger" report={false} role="alert">
                  <AlertContent>
                    <AlertDescription>{t("infraCatalog.loadFailed")}</AlertDescription>
                  </AlertContent>
                  <AlertActions>
                    <Button size="sm" variant="outline" onClick={() => void catalog.load()}>
                      {t("common.retry")}
                    </Button>
                  </AlertActions>
                </Alert>
              </Show>
              <Show
                when={!freeText().trim()}
                fallback={
                  <section class="infra-section" aria-label={t("infraCatalog.search.label")}>
                    <div class="infra-section-head infra-section-head-row">
                      <Heading as="h3" size="md">
                        {t("infraCatalog.search.resultsFor", { query: freeText().trim() })}
                      </Heading>
                      <Button size="sm" variant="ghost" onClick={() => searchFree("", true)}>
                        <X aria-hidden="true" />
                        {t("infraCatalog.search.clear")}
                      </Button>
                    </div>
                    <InfraSearchResults
                      search={catalog.freeSearch}
                      label={t("infraCatalog.search.label")}
                      actions={actions}
                      canAct={local()}
                      onImport={onImport}
                    />
                  </section>
                }
              >
                <Show when={catalog.selected()} keyed>
                  {(type) => (
                    <InfraTypeDetail
                      type={type}
                      catalog={catalog}
                      actions={actions}
                      local={local()}
                      onImport={onImport}
                    />
                  )}
                </Show>
              </Show>
            </div>
          </div>
        </div>
      </Show>

      <CloneDialog actions={actions} />
      <ImportDialog dialog={importDialog} />
    </section>
  );
}
