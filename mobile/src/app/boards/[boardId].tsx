import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AccessProblem, CheckingAccess } from '../../components/access/AccessScreens';
import { BoardColumnPager } from '../../components/board/BoardColumnPager';
import { BoardColumnTabs } from '../../components/board/BoardColumnTabs';
import { BoardHeader } from '../../components/board/BoardHeader';
import { BoardState } from '../../components/board/BoardState';
import { CreateTaskButton } from '../../components/board/CreateTaskButton';
import { MoveTaskErrorNotice } from '../../components/board/MoveTaskErrorNotice';
import { MoveTaskSheet } from '../../components/board/MoveTaskSheet';
import { Toast } from '../../components/board/Toast';
import { UnplacedTasksNotice } from '../../components/board/UnplacedTasksNotice';
import { CreateTaskSheet } from '../../components/createTask/CreateTaskSheet';
import { StatusNote } from '../../components/projects/ProjectParts';
import { useBoardRepository } from '../../data/BoardRepositoryContext';
import { SuccessBanner } from '../../components/task/TaskScreen';
import { groupTasksByColumn } from '../../domain/board';
import { boardCreatedIn } from '../../domain/createBoard';
import type { BoardColumn, Task } from '../../domain/models';
import { REFRESH_FAILED_MESSAGE, useBoard } from '../../hooks/useBoard';
import { useProjectAccessWatch } from '../../hooks/useProjectAccessWatch';
import { colors } from '../../theme/tokens';

const NO_COLUMNS_TITLE = 'This board has no columns';
const BOARD_ACCESS_LOST = 'You no longer have access to this project.';
const NO_COLUMNS_DESCRIPTION = 'Tasks need a column to go in. Add columns to this board, then try again.';

type FailedMove = { task: Task; column: BoardColumn; message: string };

const taskCount = (n: number) => `${n} ${n === 1 ? 'task' : 'tasks'}`;

export default function BoardScreen() {
  // `created`: opened by Create a board, once the backend returned this board.
  const { boardId, created } = useLocalSearchParams<{ boardId: string; created?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const repository = useBoardRepository();
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);
  const hideToast = useCallback(() => setToast(null), []);
  const showRefreshFailure = useCallback(() => setToast({ message: REFRESH_FAILED_MESSAGE, tone: 'error' }), []);
  const { state, retry, refresh, reloadQuietly, addCreatedTask, markNotFound, moveTask, savingTaskIds } =
    useBoard(boardId, showRefreshFailure);

  // Coming back from a task's details or Edit task: read the board again so edits show on the cards.
  const focusedBefore = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focusedBefore.current) reloadQuietly();
      focusedBefore.current = true;
    }, [reloadQuietly]),
  );
  const openTask = (task: Task) =>
    router.push({ pathname: '/tasks/[taskId]', params: { taskId: task.id, boardId } });
  const [activeColumnId, setActiveColumnId] = useState<string | null>(null);
  const [createIn, setCreateIn] = useState<string | null | undefined>(undefined);
  const [taskToMove, setTaskToMove] = useState<Task | null>(null);
  const [failedMove, setFailedMove] = useState<FailedMove | null>(null);

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const data = state.status === 'ready' ? state.data : null;
  const columns = useMemo(() => data?.board.columns ?? [], [data]);
  const grouped = useMemo(() => groupTasksByColumn(columns, data?.tasks ?? []), [columns, data]);
  const parentKeys = useMemo(
    () => Object.fromEntries((data?.tasks ?? []).map((t) => [t.id, t.readableId])),
    [data],
  );
  const counts = useMemo(
    () => Object.fromEntries(Object.entries(grouped.byColumn).map(([id, tasks]) => [id, tasks.length])),
    [grouped],
  );
  const current = Math.max(
    columns.findIndex((column) => column.id === activeColumnId),
    0,
  );
  const selectIndex = (index: number) => setActiveColumnId(columns[index]?.id ?? null);
  const openCreate = (columnId?: string) => setCreateIn(columnId ?? columns[current]?.id ?? null);

  const handleCreated = (task: Task) => {
    setCreateIn(undefined);
    setToast({ message: 'Task created', tone: 'success' });
    setActiveColumnId(task.columnId);
    addCreatedTask(task);
  };

  const startMove = async (task: Task, column: BoardColumn) => {
    setTaskToMove(null);
    if (task.columnId === column.id) return;
    setFailedMove(null);
    setActiveColumnId(column.id);
    const outcome = await moveTask(task, column);
    if (outcome.status === 'moved') {
      setToast({ message: `Moved to ${column.name}`, tone: 'success' });
    } else if (outcome.status === 'failed') {
      setFailedMove({ task, column, message: outcome.message });
      setActiveColumnId((active) => (active === column.id ? task.columnId : active));
    } else if (outcome.status === 'blocked') {
      // US-17: the card stays where it was; the task's status screen explains which tasks block it.
      setActiveColumnId((active) => (active === column.id ? task.columnId : active));
      router.push({ pathname: '/tasks/[taskId]/status', params: { taskId: task.id, boardId, reverted: '1' } });
    }
  };

  // Lost anywhere in the app, or found by the check while the board is left open.
  const lostAccess = useCallback(() => markNotFound(BOARD_ACCESS_LOST), [markNotFound]);
  useProjectAccessWatch(state.status === 'ready' ? state.data.board.projectId : null, lostAccess);

  const handleBoardNotFound = (message: string) => {
    setCreateIn(undefined);
    markNotFound(message);
  };

  let content;
  if (state.status === 'loading') {
    // Nothing of the board, not even its name, until the backend has confirmed access.
    return <CheckingAccess />;
  } else if (state.status === 'error') {
    // Refused, or not checked: the board's columns and tasks are gone from the screen either way.
    return <AccessProblem error={state.error} revoked={state.revoked} onRetry={retry} />;
  } else {
    const { board, tasks } = state.data;
    content = (
      <>
        <BoardHeader
          onBack={goBack}
          title={board.name}
          subtitle={[board.projectName, taskCount(tasks.length)].filter(Boolean).join(' · ')}
          onSearch={() => router.push({ pathname: '/boards/tasks/[boardId]', params: { boardId: board.id } })}
          onSprints={() => router.push({ pathname: '/sprints/[boardId]', params: { boardId: board.id } })}
        />
        {created === '1' ? (
          <View style={styles.banner}>
            <SuccessBanner>{boardCreatedIn(board.projectName)}</SuccessBanner>
          </View>
        ) : null}
        {board.isArchived ? (
          <View style={styles.banner}>
            <StatusNote testID="archived-board-note">Archived project · Read only. The Owner can restore it to allow changes.</StatusNote>
          </View>
        ) : null}
        {columns.length === 0 ? (
          <ScrollView
            contentContainerStyle={styles.scrollCenter}
            refreshControl={<RefreshControl refreshing={state.refreshing} onRefresh={refresh} />}
            testID="board-no-columns"
          >
            <BoardState type="error" title={NO_COLUMNS_TITLE} description={NO_COLUMNS_DESCRIPTION} onAction={refresh} />
          </ScrollView>
        ) : (
          <>
            <BoardColumnTabs columns={columns} counts={counts} activeIndex={current} onSelect={selectIndex} />
            {grouped.unplaced.length > 0 ? <UnplacedTasksNotice tasks={grouped.unplaced} /> : null}
            {failedMove ? (
              <MoveTaskErrorNotice
                taskTitle={failedMove.task.title}
                message={failedMove.message}
                onRetry={() => startMove(failedMove.task, failedMove.column)}
                onDismiss={() => setFailedMove(null)}
              />
            ) : null}
            <BoardColumnPager
              columns={columns}
              tasksByColumn={grouped.byColumn}
              members={board.members}
              activeIndex={current}
              onIndexChange={selectIndex}
              onAddTask={board.isArchived ? undefined : openCreate}
              readOnly={board.isArchived}
              savingTaskIds={savingTaskIds}
              onTaskLongPress={board.isArchived ? undefined : setTaskToMove}
              onTaskPress={openTask}
              parentKeys={parentKeys}
              refreshing={state.refreshing}
              onRefresh={refresh}
            />
            {!board.isArchived && tasks.length > 0 ? <CreateTaskButton onPress={() => openCreate()} /> : null}
          </>
        )}
        {!board.isArchived && taskToMove ? (
          <MoveTaskSheet
            task={taskToMove}
            columns={columns}
            onSelect={(column) => startMove(taskToMove, column)}
            onClose={() => setTaskToMove(null)}
          />
        ) : null}
        {!board.isArchived && createIn !== undefined ? (
          <CreateTaskSheet
            board={board}
            columnId={createIn ?? undefined}
            createTask={repository.createTask}
            onClose={() => setCreateIn(undefined)}
            onCreated={handleCreated}
            onBoardNotFound={handleBoardNotFound}
          />
        ) : null}
        {toast ? <Toast message={toast.message} tone={toast.tone} onHide={hideToast} /> : null}
      </>
    );
  }

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      {content}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  banner: { paddingHorizontal: 16, paddingBottom: 8 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingBottom: 80 },
  scrollCenter: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingBottom: 80 },
});
