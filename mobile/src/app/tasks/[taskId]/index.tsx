import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AccessProblem, CheckingAccess } from '../../../components/access/AccessScreens';
import { RelationBox } from '../../../components/task/Dependencies';
import { StatusNote } from '../../../components/projects/ProjectParts';
import { IncompleteSubtasks } from '../../../components/task/IncompleteSubtasks';
import { StatusChip, SubtaskList } from '../../../components/task/SubtaskList';
import { ErrorBanner, SuccessBanner, TaskScreen, breadcrumbFor } from '../../../components/task/TaskScreen';
import { Button } from '../../../components/ui';
import { useBoardRepository } from '../../../data/BoardRepositoryContext';
import {
  NO_DONE_COLUMN,
  remainingSubtasks,
  toCompleteTaskFailure,
  type IncompleteSubtask,
} from '../../../domain/completeTask';
import { UNASSIGNED, assigneeLabel, currentAssignees } from '../../../domain/assignee';
import { unfinishedBlockers } from '../../../domain/blockers';
import { countLabel } from '../../../domain/dependencies';
import { formatFullDate, isoToDateKey } from '../../../domain/format';
import { PRIORITY_LABELS, type Task, type TaskDetails } from '../../../domain/models';
import { SUBTASK_DELETED, SUBTASK_SAVED, isDone, isSubtask } from '../../../domain/subtask';
import { SCHEDULE_READER_VIEW } from '../../../domain/taskSchedule';
import { useTaskDetails } from '../../../hooks/useTaskDetails';
import { colors, radius } from '../../../theme/tokens';

const dateLabel = (iso: string | null | undefined) => (iso ? formatFullDate(isoToDateKey(iso)) : 'Not set');

type Completion =
  | { status: 'idle' }
  | { status: 'completing' }
  /** The backend refused: `listed` is its incompleteSubtasks. */
  | { status: 'blocked'; listed: IncompleteSubtask[] }
  /** The backend accepted: `task` is what it returned. */
  | { status: 'completed'; task: Task }
  | { status: 'failed'; message: string };

/** A task as the backend has it: details, subtasks, Mark complete, Add subtask and Edit task. */
export default function TaskDetailsScreen() {
  const { taskId, boardId, fromSummary, fromNotifications, updated, created, subtaskSaved, subtaskDeleted, deletedSubtaskId, savedSubtaskId } =
    useLocalSearchParams<{
    taskId: string;
    boardId: string;
    fromSummary?: string;
    fromNotifications?: string;
    updated?: string;
    created?: string;
    /** US-14: back from saving or deleting one of this task's subtasks. */
    subtaskSaved?: string;
    subtaskDeleted?: string;
    deletedSubtaskId?: string;
    savedSubtaskId?: string;
  }>();
  const router = useRouter();
  // A screen that only shows the task: also checked now and then while it is left open.
  const { state, retry, refresh, reload } = useTaskDetails(boardId, taskId, { poll: fromSummary !== 'true' });

  const close = () => {
    if (router.canGoBack()) router.back();
    else if (fromNotifications === 'true') router.replace('/notifications');
    else if (boardId) router.replace({ pathname: '/boards/[boardId]', params: { boardId } });
    else router.replace('/');
  };

  // Nothing of the task, not even its project, until the backend has confirmed access.
  if (state.status === 'loading') return <CheckingAccess />;
  if (state.status === 'error') {
    if (fromNotifications === 'true' && state.error.kind === 'notFound') {
      return (
        <TaskScreen title="Task unavailable" testID="notification-task-unavailable">
          <Text style={styles.description}>This task is no longer available.</Text>
          <Button
            label="Back to notifications"
            size="lg"
            block
            onPress={() => {
              if (router.canGoBack()) router.back();
              else router.replace('/notifications');
            }}
            testID="back-to-notifications"
          />
        </TaskScreen>
      );
    }
    return <AccessProblem error={state.error} revoked={state.revoked} onRetry={retry} />;
  }

  return (
    <TaskDetailsView
      key={state.details.task.id}
      details={state.details}
      boardId={boardId}
      fromNotifications={fromNotifications === 'true'}
      banner={
        subtaskDeleted
          ? SUBTASK_DELETED
          : subtaskSaved
            ? SUBTASK_SAVED
            : updated === '1'
              ? 'Task updated'
              : created === '1'
                ? 'Subtask created'
                : null
      }
      deletedSubtaskId={deletedSubtaskId}
      saveToken={subtaskSaved}
      savedSubtaskId={savedSubtaskId}
      reload={reload}
      refreshing={state.refreshing}
      onRefresh={refresh}
      onClose={close}
    />
  );
}

function TaskDetailsView({
  details,
  boardId,
  fromNotifications,
  banner,
  deletedSubtaskId,
  saveToken,
  savedSubtaskId,
  reload,
  refreshing,
  onRefresh,
  onClose,
}: {
  details: TaskDetails;
  boardId: string;
  fromNotifications: boolean;
  banner: string | null;
  /** US-14: a subtask the backend confirmed it deleted, coming back from Delete subtask. */
  deletedSubtaskId?: string;
  /** US-14: set anew each time one of its subtasks is saved: `savedSubtaskId` is that subtask. */
  saveToken?: string;
  savedSubtaskId?: string;
  reload: () => void;
  refreshing: boolean;
  onRefresh: () => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const repository = useBoardRepository();
  const { task: saved, projectName, subtasks, parent, doneColumnId } = details;
  const [completion, setCompletion] = useState<Completion>({ status: 'idle' });
  // Every subtask deleted from here while this screen stays open; one at a time comes back.
  const [deleted, setDeleted] = useState<string[]>([]);
  if (deletedSubtaskId && !deleted.includes(deletedSubtaskId)) setDeleted([...deleted, deletedSubtaskId]);

  // US-14: after a subtask is saved, screen-reader focus goes to its row, but only once the parent
  // has been read again (`stale` is what was on screen when the save came back), so it lands on
  // the saved title. Opened afresh (`stale: null`), what is shown was read after the save.
  const [seenSave, setSeenSave] = useState(saveToken);
  const [focusRequest, setFocusRequest] = useState<{ id: string; stale: TaskDetails | null } | null>(() =>
    saveToken && savedSubtaskId ? { id: savedSubtaskId, stale: null } : null,
  );
  if (saveToken !== seenSave) {
    setSeenSave(saveToken);
    setFocusRequest(saveToken && savedSubtaskId ? { id: savedSubtaskId, stale: details } : null);
  }
  const focusSubtaskId = focusRequest && details !== focusRequest.stale ? focusRequest.id : null;
  const focused = useCallback(() => setFocusRequest(null), []);
  // A ref, not state, so a second tap in the same frame can't send a second request.
  const inFlight = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Only a successful response changes the status shown; until then it's the saved one.
  const task = completion.status === 'completed' ? { ...saved, ...completion.task } : saved;
  // A parent and its subtasks may be on different boards: each opens with its own.
  const openTask = (id: string, onBoard?: string) =>
    router.push({
      pathname: '/tasks/[taskId]',
      params: { taskId: id, boardId: onBoard || boardId, ...(fromNotifications ? { fromNotifications: 'true' } : {}) },
    });

  /** US-17: the task's status, with its blockers; `reverted` after a move that was refused. */
  const openStatus = (reverted = false) =>
    router.push({
      pathname: '/tasks/[taskId]/status',
      params: { taskId: saved.id, boardId, ...(reverted ? { reverted: '1' } : {}) },
    });

  const complete = async () => {
    if (inFlight.current) return;
    if (!doneColumnId) {
      setCompletion({ status: 'failed', message: NO_DONE_COLUMN });
      return;
    }
    // US-17: Done is an active status, so unfinished blockers stop it here, before any request.
    if (unfinishedBlockers(saved).length > 0) {
      openStatus(true);
      return;
    }
    inFlight.current = true;
    setCompletion({ status: 'completing' });
    try {
      // The backend decides: it refuses while any subtask isn't done.
      const completed = await repository.completeTask(saved.id, doneColumnId);
      if (!mounted.current) return;
      setCompletion({ status: 'completed', task: completed });
    } catch (error) {
      if (!mounted.current) return;
      const failure = toCompleteTaskFailure(error);
      if (failure.kind === 'blockedByTasks') {
        // US-17: refused by the backend because other tasks aren't done; their screen explains.
        setCompletion({ status: 'idle' });
        openStatus(true);
        return;
      }
      setCompletion(
        failure.kind === 'incompleteSubtasks'
          ? { status: 'blocked', listed: failure.subtasks }
          : { status: 'failed', message: failure.message },
      );
    } finally {
      inFlight.current = false;
      // Read the parent and its children again either way, so what's shown is the backend's state.
      if (mounted.current) reload();
    }
  };

  // After a refusal, the open children as of the latest read. Coming back from a child re-reads
  // the parent, so finished children drop off; when none are left, completion can be tried again.
  // US-14: a deleted subtask no longer counts, so it leaves the refusal's list too (a listed child
  // missing from the fresh read is otherwise kept, as it may be on another board).
  const listed =
    completion.status === 'blocked'
      ? completion.listed.filter((s) => !deleted.some((d) => d.toLowerCase() === s.id.toLowerCase()))
      : [];
  const remaining = completion.status === 'blocked' ? remainingSubtasks(listed, subtasks) : [];
  const blocked = completion.status === 'blocked' && remaining.length > 0;

  const done = task.status === 'DONE';
  const completing = completion.status === 'completing';
  const allSubtasksDone = subtasks.length > 0 && subtasks.every(isDone);
  // US-14: a subtask is edited and deleted from Edit subtask, which a Reader can't open.
  const subtask = isSubtask(task);
  const canChangeSubtask = details.canEdit;

  return (
    <TaskScreen
      title="Task details"
      breadcrumb={breadcrumbFor(projectName, task.readableId)}
      onClose={onClose}
      closeDisabled={completing}
      refreshing={refreshing}
      onRefresh={onRefresh}
      testID="task-details-screen"
    >
      <StatusChip task={task} />
      {details.isArchived ? (
        <StatusNote testID="archived-task-note">Archived project · Read only. The Owner can restore it to allow changes.</StatusNote>
      ) : null}

      {blocked ? (
        <IncompleteSubtasks
          subtasks={remaining}
          known={subtasks}
          onOpen={(id) => openTask(id, subtasks.find((s) => s.id.toLowerCase() === id.toLowerCase())?.boardId)}
          onBack={() => setCompletion({ status: 'idle' })}
        />
      ) : (
        <>
          {completion.status === 'completed' ? (
            <SuccessBanner>Task completed</SuccessBanner>
          ) : banner ? (
            <SuccessBanner>{banner}</SuccessBanner>
          ) : null}
          {!done && completion.status !== 'completed' && allSubtasksDone ? (
            <View style={styles.note} testID="all-subtasks-done">
              <Text style={styles.noteText}>All subtasks are complete.</Text>
            </View>
          ) : null}

          <View style={styles.summary}>
            <Text style={styles.title} testID="task-title">
              {task.title}
            </Text>
            {task.description ? (
              <Text style={styles.description} testID="task-description">
                {task.description}
              </Text>
            ) : null}
            {parent ? (
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={`Subtask of ${parent.readableId}, ${parent.title}`}
                onPress={() => openTask(parent.id, parent.boardId)}
                hitSlop={8}
                testID="parent-link"
              >
                <Text style={styles.parent}>
                  Subtask of <Text style={styles.parentKey}>{parent.readableId}</Text> · {parent.title}
                </Text>
              </Pressable>
            ) : null}
          </View>

          <View>
            <Text style={styles.row} testID="task-priority">
              Priority: {task.priority ? PRIORITY_LABELS[task.priority] : 'None'}
            </Text>
            <Text style={styles.row} testID="task-start-date">
              Start date: {dateLabel(task.startDate)}
            </Text>
            <Text style={styles.row} testID="task-due-date">
              Due date: {dateLabel(task.dueDate)}
            </Text>
            <Text style={styles.row} testID="task-assignee">
              Assignee:{' '}
              {currentAssignees(task, details.members)
                .map((a) => assigneeLabel(a.userName))
                .join(', ') || UNASSIGNED}
            </Text>
          </View>

          <SubtaskList
            subtasks={subtasks}
            members={details.members}
            onOpen={(child) => openTask(child.id, child.boardId)}
            focusId={focusSubtaskId}
            onFocused={focused}
          />
          {!details.canEdit && (subtasks.length > 0 || subtask) ? (
            <View style={styles.note} testID="reader-note">
              <Text style={styles.noteText}>{SCHEDULE_READER_VIEW}</Text>
            </View>
          ) : null}

          <View style={styles.section} testID="dependencies-summary">
            <Text style={styles.sectionHeading} accessibilityRole="header">
              Dependencies
            </Text>
            {(task.blockedBy ?? []).length + (task.blocks ?? []).length === 0 ? (
              <Text style={styles.sectionEmpty}>No dependencies yet.</Text>
            ) : (
              <>
                {(task.blockedBy ?? []).length > 0 ? (
                  <Text style={styles.sectionCount}>{countLabel('Blocked by', task.blockedBy!.length)}</Text>
                ) : null}
                {(task.blockedBy ?? []).map((link) => (
                  <RelationBox key={`by-${link.id}`} first={link} then={task} testID={`details-relation-${link.id}`} />
                ))}
                {(task.blocks ?? []).length > 0 ? (
                  <Text style={styles.sectionCount}>{countLabel('Blocks', task.blocks!.length)}</Text>
                ) : null}
                {(task.blocks ?? []).map((link) => (
                  <RelationBox key={`blocks-${link.id}`} first={task} then={link} testID={`details-relation-${link.id}`} />
                ))}
              </>
            )}
            <Button
              label="Dependencies"
              variant="outline"
              size="lg"
              block
              disabled={completing}
              onPress={() => router.push({ pathname: '/tasks/[taskId]/dependencies', params: { taskId: task.id, boardId } })}
              testID="dependencies-button"
            />
          </View>

          {completion.status === 'failed' ? <ErrorBanner>{completion.message}</ErrorBanner> : null}

          {details.canEdit ? (
            <View style={styles.actions}>
              <Button
                label="Add subtask"
                variant="outline"
                size="lg"
                style={styles.action}
                disabled={completing}
                onPress={() => router.push({ pathname: '/tasks/[taskId]/subtask', params: { taskId: task.id, boardId } })}
                testID="add-subtask-button"
              />
              <Button
                label={done ? 'Completed' : completing ? 'Completing…' : 'Mark complete'}
                size="lg"
                style={styles.action}
                loading={completing}
                disabled={done}
                onPress={() => void complete()}
                testID="mark-complete-button"
              />
            </View>
          ) : null}
          {canChangeSubtask ? (
            <Button
              label={subtask ? 'Edit subtask' : 'Edit task'}
              variant="outline"
              size="lg"
              block
              disabled={completing}
              onPress={() => router.push({ pathname: '/tasks/[taskId]/edit', params: { taskId: task.id, boardId } })}
              testID="edit-task-button"
            />
          ) : null}
          <Button
            label="Task schedule"
            variant="outline"
            size="lg"
            block
            accessibilityLabel="Task schedule: planned start date and due date"
            disabled={completing}
            onPress={() => router.push({ pathname: '/tasks/[taskId]/schedule', params: { taskId: task.id, boardId } })}
            testID="schedule-button"
          />
          {details.canEdit ? <Button
            label="Change status"
            variant="outline"
            size="lg"
            block
            disabled={completing}
            onPress={() => openStatus()}
            testID="change-status-button"
          /> : null}
          {details.canEdit ? <Button
            label="Assignee"
            variant="outline"
            size="lg"
            block
            accessibilityLabel="Task assignee"
            disabled={completing}
            onPress={() => router.push({ pathname: '/tasks/[taskId]/assignee', params: { taskId: task.id, boardId } })}
            testID="assignee-button"
          /> : null}
          <Button
            label="Task comments"
            variant="outline"
            size="lg"
            block
            disabled={completing}
            onPress={() => router.push({ pathname: '/tasks/[taskId]/comments', params: { taskId: task.id, boardId } })}
            testID="task-comments-button"
          />
          <Button
            label="Task history"
            variant="outline"
            size="lg"
            block
            disabled={completing}
            onPress={() => router.push({
              pathname: '/tasks/[taskId]/history',
              params: { taskId: task.id, boardId, ...(fromNotifications ? { fromNotifications: 'true' } : {}) },
            })}
            testID="task-history-button"
          />
        </>
      )}
    </TaskScreen>
  );
}

const styles = StyleSheet.create({
  state: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 48 },
  summary: { gap: 8 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700', color: colors.foreground },
  description: { fontSize: 15, lineHeight: 22, color: colors.mutedForeground },
  parent: { fontSize: 14, lineHeight: 20, color: colors.mutedForeground, textDecorationLine: 'underline' },
  parentKey: { fontWeight: '600', color: colors.foreground },
  note: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.muted,
  },
  noteText: { fontSize: 14, lineHeight: 20, color: colors.foreground },
  actions: { flexDirection: 'row', gap: 8 },
  section: { gap: 10 },
  sectionHeading: { fontSize: 15, lineHeight: 22, fontWeight: '600', color: colors.foreground },
  sectionCount: { fontSize: 13, lineHeight: 18, color: colors.mutedForeground },
  sectionEmpty: { fontSize: 14, lineHeight: 20, color: colors.mutedForeground },
  action: { flex: 1 },
  row: {
    fontSize: 15,
    lineHeight: 22,
    color: colors.foreground,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
});
