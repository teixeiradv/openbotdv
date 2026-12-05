import type { TerminalReadSummary } from "@openbot/contracts/ipc";
import { useQuery } from "@tanstack/react-query";
import { router, useIsFocused, useLocalSearchParams } from "expo-router";
import { Button, Typography } from "heroui-native";
import { Pressable, View } from "react-native";
import Animated from "react-native-reanimated";
import { useQueryScope } from "@/features/auth/context/mobile-session-context";
import { TERMINAL_READ_REFRESH_INTERVAL_MS, terminalListQueryKey } from "@/features/servers/model/terminal-read-model";
import {
  useMobileWorkspaceActions,
  useMobileWorkspaceSelector,
} from "@/features/workspace/context/mobile-workspace-context";
import { LargeTitleScrollView } from "@/shared/components/large-title";
import { useText } from "@/shared/lib/text";
import { typeScale } from "@/shared/lib/type-scale";

export function ServerTerminalsScreen() {
  const { t } = useText();
  const { serverId } = useLocalSearchParams<{ serverId: string }>();
  const queryScope = useQueryScope();
  const focused = useIsFocused();
  const server = useMobileWorkspaceSelector((workspace) => workspace.servers.find((item) => item.id === serverId));
  const canRead = useMobileWorkspaceSelector((workspace) => workspace.canReadTerminals(serverId));
  const { listTerminals } = useMobileWorkspaceActions();
  const online = server?.state === "online";
  const terminalsQuery = useQuery({
    queryKey: terminalListQueryKey(queryScope, serverId),
    queryFn: () => listTerminals(serverId),
    enabled: focused && online && canRead,
    refetchInterval: TERMINAL_READ_REFRESH_INTERVAL_MS,
    refetchIntervalInBackground: false,
    retry: false,
  });
  const title = t("mobile.app.route.terminals");
  const terminals = terminalsQuery.data ?? [];

  function emptyState() {
    const message = !server
      ? t("mobile.server.unavailable")
      : !canRead
        ? t("mobile.server.terminals.unsupported")
        : !online
          ? t("mobile.server.terminals.offline")
          : terminalsQuery.isError
            ? t("mobile.server.terminals.loadFailed")
            : terminalsQuery.isPending
              ? t("mobile.server.terminals.loading")
              : t("mobile.server.terminals.empty");
    return (
      <View className="gap-2 px-5 py-4">
        <Typography.Paragraph
          accessibilityRole={terminalsQuery.isError ? "alert" : undefined}
          className="text-muted"
          style={typeScale.preview}
        >
          {message}
        </Typography.Paragraph>
        {terminalsQuery.isError && canRead && online ? (
          <Button variant="ghost" onPress={() => void terminalsQuery.refetch()}>
            <Button.Label>{t("common.retry")}</Button.Label>
          </Button>
        ) : null}
      </View>
    );
  }

  function renderTerminal({ item }: { item: TerminalReadSummary }) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${item.title}, ${t(item.running ? "mobile.server.terminals.running" : "mobile.server.terminals.stopped")}`}
        className="min-h-16 flex-row items-center gap-3 px-5 py-3"
        onPress={() =>
          router.push({
            pathname: "/server-terminals/[agentId]",
            params: { serverId, agentId: item.agentId },
          })
        }
        style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
      >
        <View className="min-w-0 flex-1 gap-0.5">
          <Typography.Paragraph className="font-medium" numberOfLines={1} style={typeScale.rowTitle}>
            {item.title}
          </Typography.Paragraph>
          <Typography.Paragraph className="text-muted" numberOfLines={1} style={typeScale.caption}>
            {item.cwd}
          </Typography.Paragraph>
        </View>
        <Typography.Paragraph className="text-muted" numberOfLines={1} style={typeScale.caption}>
          {t(item.running ? "mobile.server.terminals.running" : "mobile.server.terminals.stopped")}
        </Typography.Paragraph>
      </Pressable>
    );
  }

  return (
    <LargeTitleScrollView
      title={title}
      caption={server?.name}
      renderScroll={(scrollProps, largeTitle) => (
        <Animated.FlatList
          {...scrollProps}
          data={terminals}
          keyExtractor={(item) => item.agentId}
          renderItem={renderTerminal}
          ListHeaderComponent={
            <View>
              {largeTitle}
              {terminals.length > 0 && terminalsQuery.isError ? (
                <Typography.Paragraph accessibilityRole="alert" className="px-5 py-3 text-muted">
                  {t("mobile.server.terminals.loadFailed")}
                </Typography.Paragraph>
              ) : null}
            </View>
          }
          ListEmptyComponent={emptyState}
          refreshing={terminalsQuery.isRefetching}
          onRefresh={() => void terminalsQuery.refetch()}
          initialNumToRender={12}
          removeClippedSubviews={false}
        />
      )}
    />
  );
}
