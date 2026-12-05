import type { TerminalReadDetail, TerminalReadSummary } from "@openbot/contracts/ipc";
import type { AppTextKey } from "@openbot/i18n";
import { Button, Dialog, X } from "@openbot/ui";
import { useText } from "@openbot/ui/text";
import { createEffect, createSignal, For, Show } from "solid-js";
import { terminalPort } from "./terminal-port";
import { redactTerminalLine } from "./terminal-read-security";
import "./terminal-read-panel.css";

export function TerminalReadPanel(props: { serverId: string; embedded?: boolean }) {
  const { t, errorMessage } = useText();
  const [open, setOpen] = createSignal(false);
  const [terminals, setTerminals] = createSignal<TerminalReadSummary[]>([]);
  const [selectedId, setSelectedId] = createSignal<string | null>(null);
  const [detail, setDetail] = createSignal<TerminalReadDetail | null>(null);
  const [listError, setListError] = createSignal<string | null>(null);
  const [detailError, setDetailError] = createSignal<string | null>(null);
  const [loading, setLoading] = createSignal(true);
  let listRequest = 0;
  let tailRequest = 0;

  const refreshList = async (serverId: string) => {
    const request = ++listRequest;
    try {
      const result = await terminalPort().terminal.list(serverId);
      if (request !== listRequest) return;
      setTerminals(result);
      setListError(null);
      setLoading(false);
      if (selectedId() && !result.some((terminal) => terminal.agentId === selectedId())) {
        setSelectedId(null);
        setDetail(null);
      }
    } catch (error) {
      if (request !== listRequest) return;
      setListError(errorMessage(error, t("agent.terminal.read.listFailed")));
      setLoading(false);
    }
  };

  createEffect(
    () => [props.serverId, props.embedded, open()] as const,
    ([serverId, embedded, isOpen]) => {
      if (!serverId || (!embedded && !isOpen)) return;
      setLoading(true);
      void refreshList(serverId);
      const timer = window.setInterval(() => void refreshList(serverId), 4_000);
      return () => {
        window.clearInterval(timer);
        listRequest += 1;
      };
    },
  );

  createEffect(
    () => [selectedId(), props.serverId, props.embedded, open()] as const,
    ([agentId, serverId, embedded, isOpen]) => {
      if (!agentId || (!embedded && !isOpen)) {
        setDetail(null);
        setDetailError(null);
        return;
      }
      let active = true;
      const refreshTail = async () => {
        const request = ++tailRequest;
        try {
          const result = await terminalPort().terminal.tail(agentId, serverId);
          if (!active || request !== tailRequest) return;
          setDetail(result);
          setDetailError(null);
        } catch (error) {
          if (!active || request !== tailRequest) return;
          setDetailError(errorMessage(error, t("agent.terminal.read.tailFailed")));
        }
      };
      void refreshTail();
      const timer = window.setInterval(() => void refreshTail(), 3_000);
      return () => {
        active = false;
        window.clearInterval(timer);
        tailRequest += 1;
      };
    },
  );

  const content = () => (
    <div class="terminal-read-layout">
      <section class="terminal-read-list" aria-label={t("agent.terminal.read.listLabel")}>
        <Show when={listError()}>
          {(message) => (
            <p class="terminal-read-error" role="alert">
              {message()}
            </p>
          )}
        </Show>
        <Show when={!listError() && loading()}>
          <p class="terminal-read-muted" role="status">
            {t("agent.terminal.read.loading")}
          </p>
        </Show>
        <Show when={!loading() && !listError() && terminals().length === 0}>
          <p class="terminal-read-muted">{t("agent.terminal.read.empty")}</p>
        </Show>
        <ul>
          <For each={terminals()}>
            {(terminal) => (
              <li>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  class="terminal-read-row"
                  data-selected={selectedId() === terminal.agentId ? "true" : undefined}
                  aria-pressed={selectedId() === terminal.agentId ? "true" : "false"}
                  onClick={() => {
                    setSelectedId(terminal.agentId);
                  }}
                >
                  <span class="terminal-read-row-title">{terminal.title}</span>
                  <span class="terminal-read-row-meta">
                    <span>
                      {terminal.running ? t("agent.terminal.read.running") : t("agent.terminal.read.stopped")}
                    </span>
                    <span title={terminal.cwd}>{terminal.cwd}</span>
                    <span>{formatUpdatedAt(terminal.updatedAt, t)}</span>
                  </span>
                </Button>
              </li>
            )}
          </For>
        </ul>
      </section>
      <section class="terminal-read-tail" aria-label={t("agent.terminal.read.outputLabel")}>
        <Show when={selectedId()} fallback={<p class="terminal-read-muted">{t("agent.terminal.read.choose")}</p>}>
          <Show when={detailError()}>
            {(message) => (
              <p class="terminal-read-error" role="alert">
                {message()}
              </p>
            )}
          </Show>
          <Show when={detail()} fallback={<p class="terminal-read-muted">{t("agent.terminal.read.tailLoading")}</p>}>
            {(current) => (
              <pre aria-live="off">
                <For each={current().lines}>{(line) => <span>{redactTerminalLine(line)}</span>}</For>
              </pre>
            )}
          </Show>
        </Show>
      </section>
    </div>
  );

  if (props.embedded) {
    return (
      <section class="terminal-read-embedded" aria-label={t("agent.terminal.read.title")}>
        <header>
          <h2>{t("agent.terminal.read.title")}</h2>
          <span>{t("agent.terminal.read.refreshing")}</span>
        </header>
        {content()}
      </section>
    );
  }

  return (
    <>
      <Button type="button" variant="ghost" size="sm" class="terminal-read-trigger" onClick={() => setOpen(true)}>
        {t("agent.terminal.read.title")}
      </Button>
      <Dialog.Root open={open()} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay class="terminal-read-overlay">
            <Dialog.Content class="terminal-read-dialog" aria-describedby="terminal-read-description">
              <header class="terminal-read-header">
                <div>
                  <Dialog.Title>{t("agent.terminal.read.title")}</Dialog.Title>
                  <Dialog.Description id="terminal-read-description">
                    {t("agent.terminal.read.description")}
                  </Dialog.Description>
                </div>
                <Dialog.CloseButton class="terminal-read-close" aria-label={t("agent.terminal.read.close")}>
                  <X aria-hidden="true" />
                </Dialog.CloseButton>
              </header>
              {content()}
            </Dialog.Content>
          </Dialog.Overlay>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

function formatUpdatedAt(updatedAt: number | null, t: (key: AppTextKey) => string): string {
  return updatedAt === null ? t("agent.terminal.read.neverUpdated") : new Date(updatedAt).toLocaleTimeString();
}
