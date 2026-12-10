import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View, type ViewInstance } from 'react-native';

import { AccessProblem, CheckingAccess } from '../../../components/access/AccessScreens';
import { ErrorBanner, TaskScreen, breadcrumbFor } from '../../../components/task/TaskScreen';
import { Button } from '../../../components/ui';
import { useBoardRepository } from '../../../data/BoardRepositoryContext';
import type { Task, TaskDetails } from '../../../domain/models';
import {
  DELETE_READER_VIEW,
  NOT_A_SUBTASK,
  deleteFailedMessage,
  deleteSubtaskText,
  hasChildrenMessage,
  hasChildrenText,
  isSubtask,
  toDeleteSubtaskFailure,
  type NamedChild,
} from '../../../domain/subtask';
import { useBackLock } from '../../../hooks/useProjectMembers';
import { useReturnToParent } from '../../../hooks/useReturnToParent';
import { useTaskDetails } from '../../../hooks/useTaskDetails';
import { colors, radius, touchTarget } from '../../../theme/tokens';

const sameId = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.toLowerCase() === b.toLowerCase();

/**
 * US-14: confirm deleting one subtask. Nothing is sent before Delete subtask is pressed, and then
 * only `deleteSubtask` with this subtask's id: the backend never deletes its parent, the parent's
 * other subtasks, or children of its own (it refuses while there are any).
 */
export default function DeleteSubtaskScreen() {
  const { taskId, boardId } = useLocalSearchParams<{ taskId: string; boardId: string }>();
  const router = useRouter();
  const { state, retry, recheck } = useTaskDetails(boardId, taskId);
  const returnToParent = useReturnToParent(taskId);

  const back = () => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/tasks/[taskId]', params: { taskId, boardId } });
  };

  if (state.status === 'loading') return <CheckingAccess />;
  if (state.status === 'error') return <AccessProblem error={state.error} revoked={state.revoked} onRetry={retry} />;

  const { details } = state;
  const { task } = details;
  // Only a task with a saved parent is a subtask; how it was reached doesn't make it one.
  if (!isSubtask(task)) return <CannotDelete details={details} message={NOT_A_SUBTASK} onBack={back} />;
  if (!details.canEdit) return <CannotDelete details={details} note={DELETE_READER_VIEW} onBack={back} />;

  return (
    <DeleteConfirmation
      key={task.id}
      details={details}
      onBack={back}
      recheck={recheck}
      onOpenTask={(id, onBoard) => router.push({ pathname: '/tasks/[taskId]', params: { taskId: id, boardId: onBoard || boardId } })}
      onViewSubtask={() => router.dismissTo({ pathname: '/tasks/[taskId]', params: { taskId, boardId } })}
      // Back to the parent, which reads its subtasks again from the backend.
      onDeleted={(parent, deletedTaskId) =>
        returnToParent(parent.id, parent.boardId || boardId, 'subtaskDeleted', { deletedSubtaskId: deletedTaskId })
      }
    />
  );
}

/** Not a subtask, or a Reader: the subtask stays and nothing can be sent from here. */
function CannotDelete({
  details,
  message,
  note,
  onBack,
}: {
  details: TaskDetails;
  message?: string;
  note?: string;
  onBack: () => void;
}) {
  const { task, projectName } = details;
  return (
    <TaskScreen
      title="Delete subtask"
      breadcrumb={breadcrumbFor(projectName, task.readableId)}
      onClose={onBack}
      testID="delete-subtask-unavailable"
    >
      <Text style={styles.subtitle}>
        {task.readableId} · {task.title}
      </Text>
      {message ? <ErrorBanner>{message}</ErrorBanner> : null}
      {note ? (
        <View style={styles.note} testID="reader-note">
          <Text style={styles.noteText}>{note}</Text>
        </View>
      ) : null}
      <Button label="Back" variant="outline" size="lg" block style={styles.button} onPress={onBack} testID="back-button" />
    </TaskScreen>
  );
}

type Deletion =
  | { status: 'asking' }
  | { status: 'deleting' }
  /** Still there after a refusal or failure; Delete subtask can be tried again unless `final`. */
  | { status: 'failed'; message: string; final: boolean }
  /** Refused: it has subtasks of its own, which the backend named. */
  | { status: 'hasChildren'; children: NamedChild[] };

function DeleteConfirmation({
  details,
  onBack,
  recheck,
  onOpenTask,
  onViewSubtask,
  onDeleted,
}: {
  details: TaskDetails;
  onBack: () => void;
  recheck: () => Promise<'kept' | 'lost' | 'unverified'>;
  onOpenTask: (taskId: string, boardId?: string) => void;
  onViewSubtask: () => void;
  onDeleted: (parent: Task, deletedTaskId: string) => void;
}) {
  const repository = useBoardRepository();
  const { task, parent, projectName } = details;
  const parentKey = parent?.readableId ?? 'its parent task';
  const [deletion, setDeletion] = useState<Deletion>({ status: 'asking' });
  // A ref, not state, so a second tap in the same frame can't send a second request.
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const keepRef = useRef<ViewInstance>(null);
  useEffect(() => {
    mounted.current = true;
    // The design puts initial focus on the safe action, Keep subtask.
    if (keepRef.current) AccessibilityInfo.sendAccessibilityEvent(keepRef.current, 'focus');
    return () => {
      mounted.current = false;
    };
  }, []);
  const deleting = deletion.status === 'deleting';
  useBackLock(deleting);

  /** Null once the backend has deleted it. */
  const attempt = async (): Promise<Deletion | { status: 'deleted'; parent: Task } | null> => {
    try {
      const result = await repository.deleteSubtask(task.id);
      // Only this subtask, under this parent: anything else is an answer that can't be trusted.
      if (sameId(result.deletedTaskId, task.id) && sameId(result.parentTask.id, task.parentTaskId)) {
        return { status: 'deleted', parent: result.parentTask };
      }
    } catch (error) {
      const failure = toDeleteSubtaskFailure(error);
      if (failure.kind === 'hasChildren') return { status: 'hasChildren', children: failure.children };
      if (failure.kind === 'refused') return { status: 'failed', message: failure.message, final: true };
      // notFound or uncertain: fall through and ask the backend what is there now.
    }
    // Gone, access lost, or no usable answer: read the subtask again before saying either way.
    // If it is gone or can't be confirmed, this screen gives way to the access screen.
    const outcome = await recheck();
    return outcome === 'kept' ? { status: 'failed', message: deleteFailedMessage(parentKey), final: false } : null;
  };

  const remove = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setDeletion({ status: 'deleting' });
    const result = await attempt();
    inFlight.current = false;
    if (!mounted.current || !result) return;
    if (result.status === 'deleted') onDeleted(result.parent, task.id);
    else setDeletion(result);
  };

  if (deletion.status === 'hasChildren') {
    return (
      <HasChildren
        details={details}
        parentKey={parentKey}
        named={deletion.children}
        onOpenTask={onOpenTask}
        onViewSubtask={onViewSubtask}
        onBack={onBack}
      />
    );
  }

  return (
    <TaskScreen
      title="Delete this subtask?"
      breadcrumb={breadcrumbFor(projectName, task.readableId)}
      onClose={onBack}
      closeDisabled={deleting}
      testID="delete-subtask-screen"
    >
      <Stack.Screen options={{ gestureEnabled: !deleting }} />
      <Text style={styles.subtitle} testID="delete-subtask-name">
        {task.readableId} · {task.title}
      </Text>
      <Text style={styles.text}>{deleteSubtaskText(task.readableId, parentKey)}</Text>
      {deletion.status === 'failed' ? <ErrorBanner>{deletion.message}</ErrorBanner> : null}
      <View style={styles.actions}>
        {deletion.status === 'failed' && deletion.final ? null : (
          <Button
            label={deleting ? 'Deleting…' : 'Delete subtask'}
            size="lg"
            block
            loading={deleting}
            style={styles.button}
            onPress={() => void remove()}
            testID="confirm-delete-subtask"
          />
        )}
        <Button
          ref={keepRef}
          label="Keep subtask"
          variant="outline"
          size="lg"
          block
          disabled={deleting}
          style={styles.button}
          onPress={onBack}
          testID="keep-subtask"
        />
      </View>
    </TaskScreen>
  );
}

/**
 * The backend refused: the subtask has subtasks of its own. Each one it named is listed (a link
 * when it is on this board); nothing was deleted and nothing is retried or deleted for the user.
 */
function HasChildren({
  details,
  parentKey,
  named,
  onOpenTask,
  onViewSubtask,
  onBack,
}: {
  details: TaskDetails;
  parentKey: string;
  named: NamedChild[];
  onOpenTask: (taskId: string, boardId?: string) => void;
  onViewSubtask: () => void;
  onBack: () => void;
}) {
  const { task, projectName, subtasks } = details;
  // The backend's list, or the children on this board if its message couldn't be read.
  const children: { readableId: string; title: string; id?: string; boardId?: string }[] =
    named.length > 0
      ? named.map((child) => {
          const known = subtasks.find((s) => s.readableId === child.readableId);
          return { ...child, id: known?.id, boardId: known?.boardId };
        })
      : subtasks.map((s) => ({ readableId: s.readableId, title: s.title, id: s.id, boardId: s.boardId }));

  return (
    <TaskScreen
      title="Cannot delete subtask"
      breadcrumb={breadcrumbFor(projectName, task.readableId)}
      onClose={onBack}
      testID="subtask-has-children"
    >
      <Text style={styles.subtitle}>
        {task.readableId} · {task.title}
      </Text>
      <Text style={styles.text}>{hasChildrenText(task.readableId, parentKey)}</Text>
      <ErrorBanner>{hasChildrenMessage(task.readableId, children.length || 1)}</ErrorBanner>
      <View style={styles.children}>
        {children.map((child) => {
          const content = (
            <>
              <View style={styles.childText}>
                <Text style={styles.childTitle}>
                  {child.readableId} · {child.title}
                </Text>
                <Text style={styles.childMeta}>Subtask of {task.readableId}</Text>
              </View>
              {child.id ? <Text style={styles.chevron}>›</Text> : null}
            </>
          );
          return child.id ? (
            <Pressable
              key={child.readableId}
              accessibilityRole="link"
              accessibilityLabel={`${child.readableId}, ${child.title}, subtask of ${task.readableId}`}
              accessibilityHint="Opens the subtask."
              onPress={() => onOpenTask(child.id!, child.boardId)}
              style={({ pressed }) => [styles.child, pressed && styles.childPressed]}
              testID={`child-${child.readableId}`}
            >
              {content}
            </Pressable>
          ) : (
            <View key={child.readableId} style={styles.child} testID={`child-${child.readableId}`}>
              {content}
            </View>
          );
        })}
      </View>
      <View style={styles.actions}>
        <Button
          label="View child subtasks"
          size="lg"
          block
          style={styles.button}
          onPress={onViewSubtask}
          testID="view-child-subtasks"
        />
        <Button label="Back to subtask" variant="outline" size="lg" block style={styles.button} onPress={onBack} testID="back-to-subtask" />
      </View>
    </TaskScreen>
  );
}

const styles = StyleSheet.create({
  subtitle: { fontSize: 14, lineHeight: 20, color: colors.mutedForeground },
  text: { fontSize: 16, lineHeight: 24, color: colors.foreground },
  actions: { gap: 12 },
  button: { height: 48 },
  note: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.muted,
  },
  noteText: { fontSize: 14, lineHeight: 20, color: colors.foreground },
  children: { gap: 8 },
  child: {
    minHeight: touchTarget + 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.card,
  },
  childPressed: { backgroundColor: colors.muted },
  childText: { flex: 1, gap: 2 },
  childTitle: { fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.foreground },
  childMeta: { fontSize: 12, lineHeight: 16, color: colors.mutedForeground },
  chevron: { fontSize: 20, lineHeight: 24, color: colors.mutedForeground },
});
