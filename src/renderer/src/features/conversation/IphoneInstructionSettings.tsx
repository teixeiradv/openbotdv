import type {
  EnqueueIphoneInstructionInput,
  IphoneInstructionQueueResult,
  IphoneInstructionV1,
} from "@openbot/contracts/iphone-instruction-v1";
import { Button, Input, Text } from "@openbot/ui";
import { ResizableTextarea } from "@openbot/ui/components/ResizableTextarea";
import { SettingsField, SettingsPanelHeader } from "@openbot/ui/components/SettingsPanel";
import { useText } from "@openbot/ui/text";
import { createMemo, createSignal, createStore, For, Show } from "solid-js";
import { type IphoneInstructionKind, iphoneInstructionFromForm } from "./iphone-instruction-form";
import "./iphone-instruction-settings.css";

interface IphoneInstructionSettingsProps {
  agentId: string;
  automationAllowed: boolean;
  enqueue: (input: EnqueueIphoneInstructionInput) => Promise<IphoneInstructionQueueResult>;
  onBack: () => void;
  onClose: () => void;
}

const ACTIONS: readonly IphoneInstructionKind[] = [
  "open_app",
  "create_reminder",
  "play_media",
  "dictate_text",
  "send_message",
];

export function IphoneInstructionSettings(props: IphoneInstructionSettingsProps) {
  const { t } = useText();
  const [kind, setKind] = createSignal<IphoneInstructionKind>("create_reminder");
  const [fields, setFields] = createStore({ app: "", title: "", url: "", prompt: "", recipient: "", text: "" });
  const [review, setReview] = createSignal<IphoneInstructionV1 | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [reason, setReason] = createSignal<Extract<IphoneInstructionQueueResult, { ok: false }>["reason"]>();
  const [expiresAt, setExpiresAt] = createSignal<number | null>(null);
  const instruction = createMemo(() => iphoneInstructionFromForm(kind(), fields));

  function changeKind(next: IphoneInstructionKind): void {
    setKind(next);
    setReview(null);
    setReason(undefined);
    setExpiresAt(null);
  }

  function changeField(field: keyof typeof fields, value: string): void {
    setFields((state) => {
      state[field] = value;
    });
    setReview(null);
    setReason(undefined);
    setExpiresAt(null);
  }

  function actionLabel(action: IphoneInstructionKind): string {
    switch (action) {
      case "open_app":
        return t("agent.iphoneInstructions.openApp");
      case "create_reminder":
        return t("agent.iphoneInstructions.createReminder");
      case "play_media":
        return t("agent.iphoneInstructions.playMedia");
      case "dictate_text":
        return t("agent.iphoneInstructions.dictateText");
      case "send_message":
        return t("agent.iphoneInstructions.sendMessage");
    }
  }

  function previewText(value: IphoneInstructionV1): string {
    switch (value.kind) {
      case "open_app":
        return t("agent.iphoneInstructions.previewOpenApp", { app: value.app });
      case "create_reminder":
        return t("agent.iphoneInstructions.previewReminder", { title: value.title });
      case "play_media":
        return t("agent.iphoneInstructions.previewMedia", { url: value.url });
      case "dictate_text":
        return t("agent.iphoneInstructions.previewDictation", { text: value.prompt });
      case "send_message":
        return t("agent.iphoneInstructions.previewMessage", { recipient: value.recipient, text: value.text });
    }
  }

  function resultMessage(): string | undefined {
    switch (reason()) {
      case "agent_not_found":
        return t("agent.iphoneInstructions.agentMissing");
      case "automation_disabled":
        return t("agent.iphoneInstructions.automationDisabled");
      case "unavailable":
        return t("agent.iphoneInstructions.unavailable");
      default:
        return undefined;
    }
  }

  async function queue(): Promise<void> {
    const selected = review();
    if (!selected || busy()) return;
    setBusy(true);
    setReason(undefined);
    try {
      const result = await props.enqueue({ agentId: props.agentId, instruction: selected });
      if (result.ok) {
        setExpiresAt(result.expiresAt);
        setReview(null);
      } else {
        setReason(result.reason);
      }
    } catch {
      setReason("unavailable");
    } finally {
      setBusy(false);
    }
  }

  function reset(): void {
    setReview(null);
    setExpiresAt(null);
    setReason(undefined);
    setFields((state) => {
      state.app = "";
      state.title = "";
      state.url = "";
      state.prompt = "";
      state.recipient = "";
      state.text = "";
    });
  }

  return (
    <section class="iphone-instruction-settings">
      <SettingsPanelHeader
        title={t("agent.iphoneInstructions.title")}
        onBack={props.onBack}
        backLabel={t("agent.iphoneInstructions.back")}
        onClose={props.onClose}
        closeLabel={t("agentSettings.closeDetails")}
      />
      <Text as="p" variant="body" tone="muted">
        {t("agent.iphoneInstructions.description")}
      </Text>
      <Text as="p" variant="caption" tone="muted">
        {t("agent.iphoneInstructions.expiryHelp")}
      </Text>

      <Show
        when={props.automationAllowed}
        fallback={
          <Text as="p" variant="body" role="status">
            {t("agent.iphoneInstructions.automationDisabled")}
          </Text>
        }
      >
        <Show when={resultMessage()}>
          {(message) => (
            <Text as="p" variant="caption" tone="danger" role="alert">
              {message()}
            </Text>
          )}
        </Show>
        <Show when={expiresAt()}>
          {(time) => (
            <div class="iphone-instruction-result" role="status">
              <Text as="p" variant="body">
                {t("agent.iphoneInstructions.queued", { time: new Date(time()).toLocaleTimeString() })}
              </Text>
              <Button type="button" variant="outline" onClick={reset}>
                {t("agent.iphoneInstructions.queueAnother")}
              </Button>
            </div>
          )}
        </Show>
        <Show when={!expiresAt()}>
          <Show
            when={review()}
            fallback={
              <>
                <fieldset class="iphone-instruction-actions">
                  <legend>{t("agent.iphoneInstructions.title")}</legend>
                  <For each={ACTIONS}>
                    {(action) => (
                      <Button
                        type="button"
                        size="sm"
                        variant={kind() === action ? "default" : "outline"}
                        aria-pressed={kind() === action ? "true" : "false"}
                        onClick={() => changeKind(action)}
                      >
                        {actionLabel(action)}
                      </Button>
                    )}
                  </For>
                </fieldset>
                <Show when={kind() === "open_app"}>
                  <SettingsField label={t("agent.iphoneInstructions.app")}>
                    <Input value={fields.app} maxlength={500} onValueChange={(value) => changeField("app", value)} />
                  </SettingsField>
                </Show>
                <Show when={kind() === "create_reminder"}>
                  <SettingsField label={t("agent.iphoneInstructions.reminder")}>
                    <Input
                      value={fields.title}
                      maxlength={500}
                      onValueChange={(value) => changeField("title", value)}
                    />
                  </SettingsField>
                </Show>
                <Show when={kind() === "play_media"}>
                  <SettingsField label={t("agent.iphoneInstructions.mediaUrl")}>
                    <Input
                      type="url"
                      value={fields.url}
                      maxlength={500}
                      onValueChange={(value) => changeField("url", value)}
                    />
                  </SettingsField>
                </Show>
                <Show when={kind() === "dictate_text"}>
                  <SettingsField label={t("agent.iphoneInstructions.dictation")}>
                    <ResizableTextarea
                      value={fields.prompt}
                      rows="3"
                      maxlength={500}
                      resizeLabel={t("agent.iphoneInstructions.dictation")}
                      onValueChange={(value) => changeField("prompt", value)}
                    />
                  </SettingsField>
                </Show>
                <Show when={kind() === "send_message"}>
                  <SettingsField label={t("agent.iphoneInstructions.recipient")}>
                    <Input
                      value={fields.recipient}
                      maxlength={500}
                      onValueChange={(value) => changeField("recipient", value)}
                    />
                  </SettingsField>
                  <SettingsField label={t("agent.iphoneInstructions.message")}>
                    <ResizableTextarea
                      value={fields.text}
                      rows="3"
                      maxlength={500}
                      resizeLabel={t("agent.iphoneInstructions.message")}
                      onValueChange={(value) => changeField("text", value)}
                    />
                  </SettingsField>
                </Show>
                <Show when={!instruction()}>
                  <Text as="p" variant="caption" tone="muted">
                    {t("agent.iphoneInstructions.invalid")}
                  </Text>
                </Show>
                <Button
                  type="button"
                  variant="default"
                  disabled={!instruction()}
                  onClick={() => setReview(instruction())}
                >
                  {t("agent.iphoneInstructions.review")}
                </Button>
              </>
            }
          >
            {(value) => (
              <div class="iphone-instruction-review">
                <Text as="p" variant="body">
                  {t("agent.iphoneInstructions.reviewTitle")}
                </Text>
                <Text as="p" variant="body">
                  {previewText(value())}
                </Text>
                <Show when={value().kind === "send_message"}>
                  <Text as="p" variant="caption" tone="muted">
                    {t("agent.iphoneInstructions.messageConfirm")}
                  </Text>
                </Show>
                <div class="iphone-instruction-actions">
                  <Button type="button" variant="outline" disabled={busy()} onClick={() => setReview(null)}>
                    {t("agent.iphoneInstructions.edit")}
                  </Button>
                  <Button type="button" variant="default" loading={busy()} onClick={() => void queue()}>
                    {t("agent.iphoneInstructions.queue")}
                  </Button>
                </div>
              </div>
            )}
          </Show>
        </Show>
      </Show>
    </section>
  );
}
