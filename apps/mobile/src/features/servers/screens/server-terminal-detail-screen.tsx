import { useQuery } from "@tanstack/react-query";
import { useIsFocused, useLocalSearchParams } from "expo-router";
import { Button, Typography } from "heroui-native";
import { View } from "react-native";
import { useQueryScope } from "@/features/auth/context/mobile-session-context";
import {
  detailForRequestedTerminal,
  TERMINAL_READ_REFRESH_INTERVAL_MS,
  terminalDetailQueryKey,
} from "@/features/servers/model/terminal-read-model";
import {
  useMobileWorkspaceActions,
  useMobileWorkspaceSelector,
} from "@/features/workspace/context/mobile-workspace-context";
import { LargeTitleScrollView } from "@/shared/components/large-title";
import { useText } from "@/shared/lib/text";
import { typeScale } from "@/shared/lib/type-scale";

export function ServerTerminalDetailScreen() {
  const { t } = useText();
  const { serverId, agentId } = useLocalSearchParams<{ serverId: string; agentId: string }>();
  const queryScope = useQueryScope();
  const focused = useIsFocused();
  const server = useMobileWorkspaceSelector((workspace) => workspace.servers.find((item) => item.id === serverId));
  const canRead = useMobileWorkspaceSelector((workspace) => workspace.canReadTerminals(serverId));
  const agent = useMobileWorkspaceSelector((workspace) =>
    workspace.agents.find((item) => item.id === agentId && item.serverId === serverId),
  );
  const { readTerminal } = useMobileWorkspaceActions();
  const online = server?.state === "online";
  const detailQuery = useQuery({
    queryKey: terminalDetailQueryKey(queryScope, serverId, agentId),
    queryFn: () => readTerminal(agentId, serverId),
    enabled: focused && online && canRead,
    refetchInterval: TERMINAL_READ_REFRESH_INTERVAL_MS,
    refetchIntervalInBackground: false,
    retry: false,
  });
  const terminal = detailForRequestedTerminal(detailQuery.data, agentId);
  const title = terminal?.title ?? agent?.name ?? t("mobile.app.route.terminals");

  const status = terminal
    ? t(terminal.running ? "mobile.server.terminals.running" : "mobile.server.terminals.stopped")
    : null;
  const note = !server
    ? t("mobile.server.unavailable")
    : !canRead
      ? t("mobile.server.terminals.unsupported")
      : !online
        ? t("mobile.server.terminals.offline")
        : detailQuery.isError
          ? t("mobile.server.terminals.loadFailed")
          : detailQuery.isPending
            ? t("mobile.server.terminals.loading")
            : !terminal
              ? t("mobile.server.terminals.notFound")
              : null;

  return (
    <LargeTitleScrollView title={title} caption={server?.name} contentContainerClassName="px-5 pt-3">
      {!terminal ? (
        <View className="gap-2">
          <Typography.Paragraph accessibilityRole={detailQuery.isError ? "alert" : undefined} className="text-muted">
            {note}
          </Typography.Paragraph>
          {detailQuery.isError && canRead && online ? (
            <Button variant="ghost" onPress={() => void detailQuery.refetch()}>
              <Button.Label>{t("common.retry")}</Button.Label>
            </Button>
          ) : null}
        </View>
      ) : (
        <View className="gap-4">
          {detailQuery.isError ? (
            <Typography.Paragraph accessibilityRole="alert" className="text-muted">
              {t("mobile.server.terminals.loadFailed")}
            </Typography.Paragraph>
          ) : null}
          <View className="gap-1">
            <Typography.Paragraph className="text-muted" style={typeScale.caption}>
              {status}
            </Typography.Paragraph>
            <Typography.Paragraph className="text-muted" selectable style={typeScale.caption}>
              {terminal.cwd}
            </Typography.Paragraph>
          </View>
          <Typography.Paragraph accessibilityRole="header" weight="medium">
            {t("mobile.server.terminals.output")}
          </Typography.Paragraph>
          <View className="rounded-grouped border border-grouped-border bg-sheet px-3 py-3">
            <Typography.Paragraph className="font-mono text-muted" selectable style={typeScale.caption}>
              {terminal.lines.slice(-80).join("\n") || t("mobile.server.terminals.noOutput")}
            </Typography.Paragraph>
          </View>
        </View>
      )}
    </LargeTitleScrollView>
  );
}
