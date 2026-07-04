import { useMemo, type ReactElement } from "react";
import { ScrollView, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { TodoListItemRow } from "@/components/message";
import { MAX_CONTENT_WIDTH } from "@/constants/layout";
import type { Theme } from "@/styles/theme";
import type { TodoListItem } from "@/types/stream";
import { buildTodoTrackPresentation } from "./track-presentation";

const ThemedChevronDown = withUnistyles(ChevronDown);

const foregroundMutedColorMapping = (theme: Theme) => ({
  color: theme.colors.foregroundMuted,
});

export interface TodoTrackProps {
  item: TodoListItem | null;
}

const TODOS_LIST_MAX_HEIGHT = 200;

export function TodoTrack({ item }: TodoTrackProps): ReactElement | null {
  const { t } = useTranslation();

  const surfaceStyle = useMemo(() => [styles.surface, styles.surfaceExpanded], []);
  const headerStyle = useMemo(() => [styles.header, styles.headerDivider], []);

  const presentation = useMemo(() => buildTodoTrackPresentation(item?.items ?? []), [item]);

  if (!presentation) {
    return null;
  }

  const progressLabel = t("todos.trackProgress", {
    completed: presentation.completedCount,
    total: presentation.totalCount,
  });
  const headerLabel = `${progressLabel} · ${presentation.nextTask}`;

  return (
    <View style={styles.outer} testID="todos-track">
      <View style={styles.track}>
        <View style={surfaceStyle}>
          <View testID="todos-track-header" style={headerStyle}>
            <ThemedChevronDown size={12} uniProps={foregroundMutedColorMapping} />
            <Text style={styles.headerLabel} numberOfLines={1}>
              {headerLabel}
            </Text>
          </View>
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            nestedScrollEnabled
          >
            {presentation.entries.map((entry) => (
              <TodoListItemRow key={entry.text} text={entry.text} completed={entry.completed} />
            ))}
          </ScrollView>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  outer: {
    width: "100%",
    alignItems: "center",
    paddingHorizontal: theme.spacing[4],
  },
  track: {
    width: "100%",
    maxWidth: MAX_CONTENT_WIDTH,
    marginBottom: -theme.spacing[4],
  },
  surface: {
    alignSelf: "stretch",
    backgroundColor: theme.colors.surface1,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.borderAccent,
    borderBottomWidth: 0,
    borderTopLeftRadius: theme.borderRadius["2xl"],
    borderTopRightRadius: theme.borderRadius["2xl"],
    overflow: "hidden",
  },
  surfaceExpanded: {
    paddingBottom: theme.spacing[4],
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
  },
  headerDivider: {
    borderBottomWidth: theme.borderWidth[1],
    borderBottomColor: theme.colors.border,
  },
  headerLabel: {
    flexShrink: 1,
    minWidth: 0,
    fontSize: theme.fontSize.xs,
    color: theme.colors.foregroundMuted,
  },
  scroll: {
    maxHeight: TODOS_LIST_MAX_HEIGHT,
  },
  scrollContent: {
    paddingVertical: theme.spacing[1],
    paddingHorizontal: theme.spacing[3],
    gap: theme.spacing[1],
  },
}));
