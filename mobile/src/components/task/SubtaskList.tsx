import { useEffect, useRef } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View, type ViewInstance } from 'react-native';

import { UNASSIGNED, assigneeLabel, currentAssignees } from '../../domain/assignee';
import type { ColumnCategory, ProjectMember, Task } from '../../domain/models';
import { isDone } from '../../domain/subtask';
import { colors, radius } from '../../theme/tokens';
import { Button } from '../ui';

const STATUS_MARK: Record<ColumnCategory, string> = {
  BACKLOG: '○',
  TO_DO: '○',
  IN_PROGRESS: '◐',
  DONE: '✓',
  CANCELLED: '○',
};

/** The task's status as a small chip, e.g. “◐ In progress”, named after its column. */
export function StatusChip({ task }: { task: Task }) {
  return (
    <View style={styles.chip} accessibilityLabel={`Status: ${task.columnName}`} testID="task-status">
      <Text style={styles.chipText}>
        {STATUS_MARK[task.status]} {task.columnName}
      </Text>
    </View>
  );
}

/** “To do · Mina”: the subtask's status and assignees, as each row of the design shows them. */
export function subtaskMeta(subtask: Task, members: ProjectMember[]) {
  const assignees = currentAssignees(subtask, members)
    .map((a) => assigneeLabel(a.userName))
    .join(', ');
  return `${subtask.columnName} · ${assignees || UNASSIGNED}`;
}

/**
 * US-14 design: “Subtasks · 2 items” (with how many are done), then a card per subtask with its
 * key and title, its status and assignee, and an Open subtask button.
 *
 * `focusId`: once that subtask's row is on screen, screen-reader focus moves to its Open subtask
 * button (after it was saved), then `onFocused` is called.
 */
export function SubtaskList({
  subtasks,
  members = [],
  onOpen,
  focusId,
  onFocused,
}: {
  subtasks: Task[];
  members?: ProjectMember[];
  onOpen: (task: Task) => void;
  focusId?: string | null;
  onFocused?: () => void;
}) {
  const done = subtasks.filter(isDone).length;
  const rows = useRef(new Map<string, ViewInstance>());
  useEffect(() => {
    if (!focusId) return;
    const row = rows.current.get(focusId.toLowerCase());
    if (!row) return;
    AccessibilityInfo.sendAccessibilityEvent(row, 'focus');
    onFocused?.();
  }, [focusId, subtasks, onFocused]);

  return (
    <View style={styles.section} testID="subtasks">
      <View style={styles.header}>
        <Text style={styles.heading} accessibilityRole="header">
          Subtasks · {subtasks.length} {subtasks.length === 1 ? 'item' : 'items'}
        </Text>
        <Text style={styles.progress} testID="subtask-progress" accessibilityLabel={`${done} of ${subtasks.length} done`}>
          {done} / {subtasks.length} done
        </Text>
      </View>
      {subtasks.length === 0 ? (
        <Text style={styles.empty}>No subtasks yet.</Text>
      ) : (
        subtasks.map((subtask) => {
          const meta = subtaskMeta(subtask, members);
          return (
            <View key={subtask.id} style={styles.card} testID={`subtask-row-${subtask.id}`}>
              <Text style={styles.cardTitle}>
                {subtask.readableId} · {subtask.title}
              </Text>
              <Text style={styles.cardMeta}>{meta}</Text>
              <Button
                ref={(node) => {
                  if (node) rows.current.set(subtask.id.toLowerCase(), node);
                  else rows.current.delete(subtask.id.toLowerCase());
                }}
                label="Open subtask"
                accessibilityLabel={`Open subtask ${subtask.readableId}, ${subtask.title}. ${meta}`}
                variant="outline"
                size="lg"
                block
                style={styles.open}
                onPress={() => onOpen(subtask)}
                testID={`subtask-${subtask.id}`}
              />
            </View>
          );
        })
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.muted,
  },
  chipText: { fontSize: 12, lineHeight: 18, fontWeight: '500', color: colors.foreground },
  section: { gap: 12 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.muted,
  },
  heading: { flexShrink: 1, fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.foreground },
  progress: { fontSize: 13, lineHeight: 18, color: colors.mutedForeground },
  empty: { fontSize: 14, lineHeight: 20, color: colors.mutedForeground },
  card: {
    padding: 12,
    gap: 4,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    backgroundColor: colors.card,
  },
  cardTitle: { fontSize: 15, lineHeight: 22, fontWeight: '600', color: colors.foreground },
  cardMeta: { fontSize: 12, lineHeight: 16, color: colors.mutedForeground },
  open: { marginTop: 6 },
});
