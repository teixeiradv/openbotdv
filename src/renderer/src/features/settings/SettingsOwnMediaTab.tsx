import type { OwnMediaKeyCheck, OwnMediaState } from "@openbot/contracts/ipc";
import {
  Button,
  ExternalLink,
  Input,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
  SettingsSection,
  SwitchField,
  toast,
} from "@openbot/ui";
import { useText } from "@openbot/ui/text";
import { createEffect, createStore, Show } from "solid-js";
import { settingsPort } from "./settings-port";

const FAL_KEYS_URL = "https://fal.ai/dashboard/keys";

interface OwnMediaTabState {
  state: OwnMediaState | null;
  draft: string;
  busy: boolean;
  check: OwnMediaKeyCheck | null;
}

export function SettingsOwnMediaTab(props: { visible: boolean }) {
  const { t, format, errorMessage } = useText();
  const port = settingsPort();
  const [tab, setTab] = createStore<OwnMediaTabState>({ state: null, draft: "", busy: false, check: null });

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
          toast.error(errorMessage(error, t("settings.ownMedia.saveFailed")), { error }),
        );
    },
  );

  async function run(action: () => Promise<void>) {
    if (tab.busy) return;
    setTab((current) => {
      current.busy = true;
    });
    try {
      await action();
    } catch (error) {
      toast.error(errorMessage(error, t("settings.ownMedia.saveFailed")), { error });
    } finally {
      setTab((current) => {
        current.busy = false;
      });
    }
  }

  const save = () => {
    const key = tab.draft.trim();
    if (!key) return;
    void run(async () => {
      apply(await port.ownMedia.saveKey({ key }));
      setTab((current) => {
        current.draft = "";
        current.check = null;
      });
    });
  };

  const remove = () =>
    void run(async () => {
      apply(await port.ownMedia.removeKey());
      setTab((current) => {
        current.check = null;
      });
    });

  const check = () =>
    void run(async () => {
      const result = await port.ownMedia.checkKey();
      setTab((current) => {
        current.check = result;
      });
    });

  const setConfirm = (confirm: boolean) =>
    void run(async () => {
      apply(await port.ownMedia.setConfirm({ confirm }));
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
      <SettingsSection title={t("settings.ownMedia.key.title")}>
        <ItemGroup class="settings-modal-card">
          <Item class="settings-modal-row" data-settings-row="settings.ownMedia.key.title">
            <ItemContent>
              <ItemTitle>{t("settings.ownMedia.key.title")}</ItemTitle>
              <ItemDescription>{t("settings.ownMedia.key.description")}</ItemDescription>
              <Show when={tab.state?.keySaved}>
                <ItemDescription>{t("settings.ownMedia.key.saved")}</ItemDescription>
              </Show>
              <Show when={tab.state?.keyUnreadable && !tab.state?.keySaved}>
                <ItemDescription>{t("settings.ownMedia.key.unreadable")}</ItemDescription>
              </Show>
              <Show when={tab.check}>{(result) => <ItemDescription>{checkText(result())}</ItemDescription>}</Show>
            </ItemContent>
            <ItemActions>
              <Show
                when={tab.state?.keySaved}
                fallback={
                  <>
                    <Input
                      type="password"
                      size="sm"
                      autocomplete="off"
                      spellcheck={false}
                      aria-label={t("settings.ownMedia.key.title")}
                      placeholder={t("settings.ownMedia.key.placeholder")}
                      value={tab.draft}
                      disabled={tab.busy}
                      onValueChange={(value) =>
                        setTab((current) => {
                          current.draft = value;
                        })
                      }
                      onKeyDown={(event) => {
                        if (event.key === "Enter") save();
                      }}
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      type="button"
                      disabled={tab.busy || !tab.draft.trim()}
                      onClick={save}
                    >
                      {t("settings.ownMedia.key.save")}
                    </Button>
                  </>
                }
              >
                <Button variant="outline" size="sm" type="button" disabled={tab.busy} onClick={check}>
                  {t("settings.ownMedia.key.check")}
                </Button>
                <Button variant="ghost" size="sm" type="button" disabled={tab.busy} onClick={remove}>
                  {t("settings.ownMedia.key.remove")}
                </Button>
              </Show>
            </ItemActions>
          </Item>
          <Item class="settings-modal-row">
            <ItemContent>
              <Button variant="link" size="sm" type="button" onClick={() => void port.openUrl(FAL_KEYS_URL)}>
                <ExternalLink aria-hidden="true" />
                {t("settings.ownMedia.key.get")}
              </Button>
            </ItemContent>
          </Item>
        </ItemGroup>
      </SettingsSection>
      <SettingsSection title={t("settings.ownMedia.confirm.title")}>
        <ItemGroup class="settings-modal-card">
          <SwitchField
            data-settings-row="settings.ownMedia.confirm.title"
            checked={tab.state?.confirm ?? true}
            disabled={tab.busy || tab.state === null}
            onChange={setConfirm}
            label={t("settings.ownMedia.confirm.title")}
            description={t("settings.ownMedia.confirm.description")}
          />
        </ItemGroup>
      </SettingsSection>
      <SettingsSection title={t("settings.ownMedia.models.title")}>
        <ItemGroup class="settings-modal-card">
          <Item class="settings-modal-row" data-settings-row="settings.ownMedia.models.title">
            <ItemContent>
              <ItemDescription>{t("settings.ownMedia.models.description")}</ItemDescription>
            </ItemContent>
          </Item>
        </ItemGroup>
      </SettingsSection>
    </>
  );
}
