import { useEffect, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';

import type { BoardColumn, ProjectMember, Task } from '../../domain/models';
import { colors } from '../../theme/tokens';
import { Button } from '../ui';
import { BoardState } from './BoardState';
import { TaskCard, TaskCardSkeleton } from './TaskCard';

export function BoardColumnPager({
  columns,
  tasksByColumn,
  members,
  activeIndex,
  onIndexChange,
  onAddTask,
  readOnly = false,
  savingTaskIds,
  onTaskLongPress,
  onTaskPress,
  parentKeys,
  refreshing,
  onRefresh,
}: {
  columns: BoardColumn[];
  tasksByColumn: Record<string, Task[]>;
  members: ProjectMember[];
  activeIndex: number;
  onIndexChange: (index: number) => void;
  onAddTask?: (columnId: string) => void;
  readOnly?: boolean;
  savingTaskIds: ReadonlySet<string>;
  onTaskLongPress?: (task: Task) => void;
  onTaskPress?: (task: Task) => void;
  /** Task ID → readable key, to label subtasks with their parent. */
  parentKeys?: Record<string, string>;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const { width } = useWindowDimensions();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const swipedByUser = useRef(false);
  const [initialIndex] = useState(activeIndex);
  const boardEmpty = columns.every((column) => (tasksByColumn[column.id] ?? []).length === 0);

  useEffect(() => {
    swipedByUser.current = false;
    scrollRef.current?.scrollTo({ x: activeIndex * width, animated: true });
  }, [activeIndex, width]);

  return (
    <ScrollView
      ref={scrollRef}
      horizontal
      pagingEnabled
      showsHorizontalScrollIndicator={false}
      contentOffset={{ x: initialIndex * width, y: 0 }}
      onScrollBeginDrag={() => {
        swipedByUser.current = true;
      }}
      onMomentumScrollEnd={(e) => {
        if (!swipedByUser.current) return;
        swipedByUser.current = false;
        const index = Math.round(e.nativeEvent.contentOffset.x / width);
        if (index !== activeIndex && index >= 0 && index < columns.length) onIndexChange(index);
      }}
      style={styles.pager}
      testID="board-column-pager"
    >
      {columns.map((column) => {
        const tasks = tasksByColumn[column.id] ?? [];
        return (
          <ScrollView
            key={column.id}
            style={{ width }}
            contentContainerStyle={boardEmpty ? styles.emptyBoardPage : styles.page}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
            testID={`column-page-${column.id}`}
          >
            {boardEmpty ? (
              <BoardState
                type="empty"
                onAction={readOnly || !onAddTask ? undefined : () => onAddTask(column.id)}
                description={readOnly ? 'No tasks are saved on this board.' : undefined}
              />
            ) : (
              <>
                {tasks.length === 0 ? (
                  <Text style={styles.emptyColumn} testID={`column-empty-${column.id}`}>
                    No tasks in this column
                  </Text>
                ) : null}
                {tasks.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    members={members}
                    saving={savingTaskIds.has(task.id)}
                    onLongPress={readOnly || !onTaskLongPress ? undefined : () => onTaskLongPress(task)}
                    onPress={onTaskPress ? () => onTaskPress(task) : undefined}
                    parentKey={task.parentTaskId ? (parentKeys?.[task.parentTaskId] ?? '') : undefined}
                  />
                ))}
                {!readOnly && onAddTask ? <Button
                  variant="ghost"
                  size="lg"
                  icon="plus"
                  label="Add task"
                  alignStart
                  textColor={colors.mutedForeground}
                  accessibilityLabel={`Add task to ${column.name}`}
                  onPress={() => onAddTask(column.id)}
                /> : null}
              </>
            )}
          </ScrollView>
        );
      })}
    </ScrollView>
  );
}

export function BoardSkeleton() {
  return (
    <View style={styles.page} aria-busy accessibilityLabel="Loading board">
      <TaskCardSkeleton />
      <TaskCardSkeleton />
      <TaskCardSkeleton />
    </View>
  );
}

const styles = StyleSheet.create({
  pager: { flex: 1 },
  page: { paddingHorizontal: 16, paddingBottom: 120, gap: 12 },
  emptyBoardPage: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingBottom: 80 },
  emptyColumn: { fontSize: 14, lineHeight: 20, color: colors.mutedForeground, paddingHorizontal: 4, paddingTop: 8 },
});
