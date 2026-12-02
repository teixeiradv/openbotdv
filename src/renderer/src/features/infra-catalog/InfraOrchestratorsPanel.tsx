import { Button, Heading, Text } from "@openbot/ui";
import { useText } from "@openbot/ui/text";
import { For, Show } from "solid-js";
import type { RepoImportRequest } from "./InfraRepoList";
import { InfraSearchField, InfraSearchResults, InfraSortSelect } from "./InfraSearchResults";
import type { OrchestratorController } from "./infra-orchestrator-controller";
import { ORCHESTRATOR_PRESETS } from "./infra-orchestrator-search";
import type { RepoActions } from "./infra-repo-actions";

export function InfraOrchestratorsPanel(props: {
  controller: OrchestratorController;
  actions: RepoActions;
  local: boolean;
  onImport: (request: RepoImportRequest) => void;
}) {
  const { t } = useText();
  const state = () => props.controller.state;
  return (
    <div class="infra-orchestrators">
      <header class="infra-detail-head">
        <div class="infra-detail-title">
          <Heading as="h3" size="lg">
            {t("infraCatalog.tab.orchestrators")}
          </Heading>
          <Text as="p" tone="secondary" variant="body">
            {t("infraCatalog.orchestrators.intro")}
          </Text>
        </div>
      </header>
      <section class="infra-section" aria-label={t("infraCatalog.orchestrators.presets")}>
        <div class="infra-chip-row">
          <For each={ORCHESTRATOR_PRESETS} keyed={(preset) => preset.id}>
            {(preset) => (
              <Button
                size="sm"
                variant={state().presetId === preset().id ? "secondary" : "ghost"}
                aria-pressed={state().presetId === preset().id ? "true" : "false"}
                onClick={() => props.controller.choosePreset(preset().id)}
              >
                {t(preset().labelKey)}
              </Button>
            )}
          </For>
        </div>
        <div class="infra-search-bar">
          <InfraSearchField
            value={state().text}
            label={t("infraCatalog.orchestrators.searchLabel")}
            placeholder={t("infraCatalog.orchestrators.extraPlaceholder")}
            onInput={(value) => props.controller.setText(value)}
          />
          <InfraSortSelect value={state().sort} onChange={(sort) => props.controller.setSort(sort)} />
        </div>
      </section>
      <InfraSearchResults
        search={props.controller.search}
        label={t("infraCatalog.orchestrators.resultsLabel")}
        actions={props.actions}
        canAct={props.local}
        onImport={props.onImport}
      />
      <Show when={!props.local}>
        <Text tone="muted" variant="body-sm">
          {t("infraCatalog.orchestrators.localOnly")}
        </Text>
      </Show>
    </div>
  );
}
