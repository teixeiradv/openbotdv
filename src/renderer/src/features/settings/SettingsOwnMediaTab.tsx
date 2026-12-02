import type { OwnMediaKeyCheck, OwnMediaState } from "@openbot/contracts/ipc";
import type { AppTextKey } from "@openbot/i18n";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AudioLines,
  Badge,
  Button,
  CircleAlert,
  CircleCheck,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  Image,
  Input,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  SettingsSection,
  SwitchField,
  toast,
} from "@openbot/ui";
import { useText } from "@openbot/ui/text";
import { createEffect, createStore, For, Show } from "solid-js";
import { settingsPort } from "./settings-port";

const FAL_KEYS_URL = "https://fal.ai/dashboard/keys";

interface OwnMediaTabState {
  state: OwnMediaState | null;
  draft: string;
  shown: boolean;
  editing: boolean;
  busy: "save" | "check" | "remove" | "confirm" | null;
  check: OwnMediaKeyCheck | null;
}

const MODEL_ROWS = [
  { icon: Image, title: "settings.ownMedia.models.image", list: "settings.ownMedia.models.imageList" },
  { icon: Film, title: "settings.ownMedia.models.video", list: "settings.ownMedia.models.videoList" },
  { icon: AudioLines, title: "settings.ownMedia.models.audio", list: "settings.ownMedia.models.audioList" },
] as const satisfies ReadonlyArray<{ icon: typeof Image; title: AppTextKey; list: AppTextKey }>;

function ModelKindRow(props: { row: (typeof MODEL_ROWS)[number] }) {
  const { t } = useText();
  const Icon = props.row.icon;
  return (
    <Item class="settings-modal-row">
      <ItemMedia class="settings-own-media-kind" aria-hidden="true">
        <Icon />
      </ItemMedia>
      <ItemContent>
        <ItemTitle>{t(props.row.title)}</ItemTitle>
        <ItemDescription>{t(props.row.list)}</ItemDescription>
      </ItemContent>
    </Item>
  );
}

export function SettingsOwnMediaTab(props: { visible: boolean }) {
  const { t, format, errorMessage } = useText();
  const port = settingsPort();
  const [tab, setTab] = createStore<OwnMediaTabState>({
    state: null,
    draft: "",
    shown: false,
    editing: false,
    busy: null,
    check: null,
  });

  const apply = (state: OwnMediaState) =>
    setTab((current) => {
      current.state = state;
    });

  createEffect(
    () => props.visible,
    (visible) => {
      if (!visible) return;
      void port.ownMedia
        .getState()
        .then(apply, (error: unknown) =>
          toast.error(errorMessage(error, t("settings.ownMedia.loadFailed")), { error }),
        );
    },
  );

  async function run(kind: NonNullable<OwnMediaTabState["busy"]>, action: () => Promise<void>, fallback: AppTextKey) {
    if (tab.busy) return;
    setTab((current) => {
      current.busy = kind;
    });
    try {
      await action();
    } catch (error) {
      toast.error(errorMessage(error, t(fallback)), { error });
    } finally {
      setTab((current) => {
        current.busy = null;
      });
    }
  }

  const keySaved = () => tab.state?.keySaved === true;
  const editing = () => !keySaved() || tab.editing;

  const save = () => {
    const key = tab.draft.trim();
    if (!key) return;
    void run(
      "save",
      async () => {
        apply(await port.ownMedia.saveKey({ key }));
        setTab((current) => {
          current.draft = "";
          current.shown = false;
          current.editing = false;
          current.check = null;
        });
        const result = await port.ownMedia.checkKey();
        setTab((current) => {
          current.check = result;
        });
      },
      "settings.ownMedia.saveFailed",
    );
  };

  const remove = () =>
    void run(
      "remove",
      async () => {
        apply(await port.ownMedia.removeKey());
        setTab((current) => {
          current.check = null;
          current.editing = false;
        });
        toast.success(t("settings.ownMedia.key.removed"));
      },
      "settings.ownMedia.removeFailed",
    );

  const check = () =>
    void run(
      "check",
      async () => {
        const result = await port.ownMedia.checkKey();
        setTab((current) => {
          current.check = result;
        });
      },
      "settings.ownMedia.check.failed",
    );

  const setConfirm = (confirm: boolean) =>
    void run(
      "confirm",
      async () => {
        apply(await port.ownMedia.setConfirm({ confirm }));
      },
      "settings.ownMedia.confirm.failed",
    );

  const startEditing = () =>
    setTab((current) => {
      current.editing = true;
      current.draft = "";
      current.shown = false;
    });

  const stopEditing = () =>
    setTab((current) => {
      current.editing = false;
      current.draft = "";
      current.shown = false;
    });

  const balanceText = (balance: number, currency: string | null) =>
    currency === null || currency === "USD"
      ? format.currencyUsd(balance)
      : `${format.number(balance, { maximumFractionDigits: 2 })} ${currency}`;

  const checkText = (result: OwnMediaKeyCheck) => {
    switch (result.status) {
      case "valid":
        return result.balance === null
          ? t("settings.ownMedia.check.valid")
          : t("settings.ownMedia.check.balance", { balance: balanceText(result.balance, result.currency) });
      case "invalid":
        return t("settings.ownMedia.check.invalid");
      case "missing":
        return t("settings.ownMedia.check.missing");
      case "failed":
        return t("settings.ownMedia.check.failed");
    }
  };

  return (
    <>
      <SettingsSection
        title={t("settings.ownMedia.section.key")}
        description={t("settings.ownMedia.section.keyDescription")}
      >
        <ItemGroup class="settings-modal-card">
          <Item class="settings-modal-row settings-own-media-key-row" data-settings-row="settings.ownMedia.key.title">
            <ItemContent>
              <ItemTitle class="settings-own-media-key-title">
                {t("settings.ownMedia.key.title")}
                <Show when={tab.state}>
                  <Badge variant={keySaved() ? "primary-light" : "outline"}>
                    {keySaved() ? t("settings.ownMedia.key.saved") : t("settings.ownMedia.key.notSaved")}
                  </Badge>
                </Show>
              </ItemTitle>
              <ItemDescription>{t("settings.ownMedia.key.description")}</ItemDescription>
              <Show when={tab.state?.keyUnreadable && !keySaved()}>
                <ItemDescription class="settings-own-media-warning">
                  {t("settings.ownMedia.key.unreadable")}
                </ItemDescription>
              </Show>
            </ItemContent>
            <Show when={!editing()}>
              <ItemActions>
                <div class="settings-own-media-actions">
                  <Button
                    variant="outline"
                    size="sm"
                    type="button"
                    loading={tab.busy === "check"}
                    disabled={tab.busy !== null}
                    onClick={check}
                  >
                    {t("settings.ownMedia.key.check")}
                  </Button>
                  <Button variant="ghost" size="sm" type="button" disabled={tab.busy !== null} onClick={startEditing}>
                    {t("settings.ownMedia.key.replace")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    type="button"
                    loading={tab.busy === "remove"}
                    disabled={tab.busy !== null}
                    onClick={remove}
                  >
                    {t("settings.ownMedia.key.remove")}
                  </Button>
                </div>
              </ItemActions>
            </Show>
          </Item>
          <Show when={editing() && tab.state !== null}>
            <Item class="settings-modal-row">
              <form
                class="settings-own-media-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  save();
                }}
              >
                <div class="settings-own-media-field">
                  <Input
                    type={tab.shown ? "text" : "password"}
                    size="sm"
                    autocomplete="off"
                    spellcheck={false}
                    aria-label={t("settings.ownMedia.key.title")}
                    placeholder={t("settings.ownMedia.key.placeholder")}
                    value={tab.draft}
                    disabled={tab.busy !== null}
                    onValueChange={(value) =>
                      setTab((current) => {
                        current.draft = value;
                      })
                    }
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    class="settings-own-media-reveal"
                    aria-label={tab.shown ? t("settings.ownMedia.key.hide") : t("settings.ownMedia.key.show")}
                    aria-pressed={tab.shown ? "true" : "false"}
                    onClick={() =>
                      setTab((current) => {
                        current.shown = !current.shown;
                      })
                    }
                  >
                    <Show when={tab.shown} fallback={<Eye aria-hidden="true" />}>
                      <EyeOff aria-hidden="true" />
                    </Show>
                  </Button>
                </div>
                <Button
                  type="submit"
                  size="sm"
                  loading={tab.busy === "save"}
                  disabled={tab.busy !== null || !tab.draft.trim()}
                >
                  {t("settings.ownMedia.key.save")}
                </Button>
                <Show when={keySaved()}>
                  <Button type="button" variant="ghost" size="sm" disabled={tab.busy !== null} onClick={stopEditing}>
                    {t("common.cancel")}
                  </Button>
                </Show>
              </form>
            </Item>
          </Show>
          <Show when={tab.check}>
            {(result) => (
              <Item class="settings-modal-row">
                <Alert
                  class="settings-own-media-result"
                  tone={result().status === "valid" ? "success" : "danger"}
                  role="status"
                  report={false}
                >
                  <AlertIcon>
                    <Show when={result().status === "valid"} fallback={<CircleAlert aria-hidden="true" />}>
                      <CircleCheck aria-hidden="true" />
                    </Show>
                  </AlertIcon>
                  <AlertContent>
                    <AlertDescription>{checkText(result())}</AlertDescription>
                  </AlertContent>
                </Alert>
              </Item>
            )}
          </Show>
          <Item class="settings-modal-row">
            <ItemContent>
              <ItemTitle>{t("settings.ownMedia.get.title")}</ItemTitle>
              <ItemDescription>{t("settings.ownMedia.get.description")}</ItemDescription>
            </ItemContent>
            <ItemActions>
              <Button variant="outline" size="sm" type="button" onClick={() => void port.openUrl(FAL_KEYS_URL)}>
                <ExternalLink aria-hidden="true" />
                {t("settings.ownMedia.key.get")}
              </Button>
            </ItemActions>
          </Item>
        </ItemGroup>
      </SettingsSection>
      <SettingsSection title={t("settings.ownMedia.section.confirm")}>
        <ItemGroup class="settings-modal-card">
          <SwitchField
            data-settings-row="settings.ownMedia.confirm.title"
            checked={tab.state?.confirm ?? true}
            disabled={tab.busy !== null || tab.state === null}
            onChange={setConfirm}
            label={t("settings.ownMedia.confirm.title")}
            description={t("settings.ownMedia.confirm.description")}
          />
        </ItemGroup>
      </SettingsSection>
      <SettingsSection
        title={t("settings.ownMedia.models.title")}
        description={t("settings.ownMedia.models.description")}
      >
        <ItemGroup class="settings-modal-card" data-settings-row="settings.ownMedia.models.title">
          <For each={MODEL_ROWS}>{(row) => <ModelKindRow row={row} />}</For>
        </ItemGroup>
      </SettingsSection>
    </>
  );
}
