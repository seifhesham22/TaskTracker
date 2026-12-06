import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { AccessibilityInfo, BackHandler, StyleSheet, Text, View, type ViewInstance } from 'react-native';

import { AccessProblem, CheckingAccess } from '../../../components/access/AccessScreens';
import { BUTTON_HEIGHT, StatusNote } from '../../../components/projects/ProjectParts';
import { DateField } from '../../../components/task/DateField';
import { ErrorBanner, SuccessBanner, TaskScreen } from '../../../components/task/TaskScreen';
import { Button } from '../../../components/ui';
import { useBoardRepository } from '../../../data/BoardRepositoryContext';
import type { TaskDetails } from '../../../domain/models';
import {
  DATES_WILL_BE_REMOVED,
  DISCARD_SCHEDULE,
  NOT_SET,
  SCHEDULE_HINT,
  SCHEDULE_READER_VIEW,
  clearsSavedDate,
  formatScheduleDate,
  scheduleFromTask,
} from '../../../domain/taskSchedule';
import { useTaskDetails } from '../../../hooks/useTaskDetails';
import { useTaskSchedule } from '../../../hooks/useTaskSchedule';
import { colors } from '../../../theme/tokens';

/**
 * US-19: a task's planned start date and due date, opened from Task details. Owners and Writers
 * change them with the existing `updateTask`; a Reader sees the saved days only. Nothing of the
 * task is shown before the backend has confirmed access.
 */
export default function TaskScheduleScreen() {
  const { taskId, boardId } = useLocalSearchParams<{ taskId: string; boardId: string }>();
  const router = useRouter();
  const repository = useBoardRepository();
  const { state, retry, recheck } = useTaskDetails(boardId, taskId);

  const leave = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/tasks/[taskId]', params: { taskId, boardId } });
  }, [router, taskId, boardId]);
  const readTask = useCallback(() => repository.getTask(boardId ?? '', taskId ?? ''), [repository, boardId, taskId]);

  if (state.status === 'loading') return <CheckingAccess />;
  if (state.status === 'error') return <AccessProblem error={state.error} revoked={state.revoked} onRetry={retry} />;

  return (
    <ScheduleForm
      key={state.details.task.id}
      details={state.details}
      readTask={readTask}
      recheckAccess={recheck}
      onLeave={leave}
    />
  );
}

function ScheduleForm({
  details,
  readTask,
  recheckAccess,
  onLeave,
}: {
  details: TaskDetails;
  readTask: () => Promise<TaskDetails>;
  recheckAccess: () => Promise<'kept' | 'lost' | 'unverified'>;
  onLeave: () => void;
}) {
  const repository = useBoardRepository();
  const { task, canEdit } = details;
  const form = useTaskSchedule({ task, updateTask: repository.updateTask, readTask, recheckAccess });
  const { errors, phase, saving, dirty } = form;
  // A Reader sees the task as the backend has it, never a draft (e.g. after losing the role mid-edit).
  const values = canEdit ? form.values : scheduleFromTask(task);
  const startRef = useRef<ViewInstance>(null);
  const dueRef = useRef<ViewInstance>(null);

  // A date to correct gets the screen reader's focus, as the handoff asks.
  const { focusField } = form;
  useEffect(() => {
    if (!focusField) return;
    const target = focusField.field === 'dueDate' ? dueRef.current : startRef.current;
    if (target) AccessibilityInfo.sendAccessibilityEvent(target, 'focus');
  }, [focusField]);

  const cancel = () => {
    if (saving) return;
    if (dirty && phase !== 'saved') form.askDiscard();
    else onLeave();
  };

  // Android's back button: never mid-save, and never losing a draft without asking.
  const latestCancel = useRef(cancel);
  useEffect(() => {
    latestCancel.current = cancel;
  });
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      latestCancel.current();
      return true;
    });
    return () => subscription.remove();
  }, []);

  const readOnly = !canEdit;
  const hasDate = !!values.startDate || !!values.dueDate;
  const invalid = !!errors.startDate || !!errors.dueDate;
  const clearing = canEdit && phase !== 'saved' && clearsSavedDate(form.saved, values);

  return (
    <TaskScreen title="Task schedule" testID="task-schedule-screen">
      <Text style={styles.subtitle} testID="schedule-task">
        {task.readableId} · {task.title}
      </Text>

      <View style={styles.field}>
        <Text style={styles.label}>Planned start date</Text>
        <DateField
          ref={startRef}
          label="Planned start date"
          value={values.startDate}
          onChange={form.setStartDate}
          invalid={!!errors.startDate}
          disabled={saving}
          readOnly={readOnly}
          placeholder={NOT_SET}
          formatValue={formatScheduleDate}
          testID="schedule-start-date"
        />
        {errors.startDate ? (
          <Text style={styles.error} accessibilityRole="alert" testID="schedule-start-error">
            {errors.startDate}
          </Text>
        ) : null}
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>Due date</Text>
        <DateField
          ref={dueRef}
          label="Due date"
          value={values.dueDate}
          onChange={form.setDueDate}
          invalid={!!errors.dueDate}
          disabled={saving}
          readOnly={readOnly}
          placeholder={NOT_SET}
          formatValue={formatScheduleDate}
          testID="schedule-due-date"
        />
        {errors.dueDate ? (
          <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="assertive" testID="schedule-due-error">
            {errors.dueDate}
          </Text>
        ) : null}
        {canEdit && phase !== 'saved' && phase !== 'confirmDiscard' && !clearing && !errors.form ? (
          <Text style={styles.hint}>{SCHEDULE_HINT}</Text>
        ) : null}
      </View>

      {readOnly ? (
        <>
          <StatusNote testID="schedule-reader-view">{SCHEDULE_READER_VIEW}</StatusNote>
          <Button label="Back to task" variant="outline" size="lg" block style={styles.button} onPress={onLeave} testID="back-to-task" />
        </>
      ) : phase === 'saved' ? (
        <>
          <SuccessBanner>{form.notice ?? ''}</SuccessBanner>
          <Button label="Back to task" variant="outline" size="lg" block style={styles.button} onPress={onLeave} testID="back-to-task" />
        </>
      ) : phase === 'confirmDiscard' ? (
        <>
          <StatusNote announce role="alert" testID="schedule-discard">
            {DISCARD_SCHEDULE}
          </StatusNote>
          <Button label="Keep editing" size="lg" block style={styles.button} onPress={form.keepEditing} testID="keep-editing" />
          <Button
            label="Discard changes"
            variant="outline"
            size="lg"
            block
            style={styles.button}
            onPress={() => {
              form.discard();
              onLeave();
            }}
            testID="discard-changes"
          />
        </>
      ) : (
        <>
          {clearing ? <StatusNote testID="schedule-clearing">{DATES_WILL_BE_REMOVED}</StatusNote> : null}
          {errors.form ? <ErrorBanner>{errors.form}</ErrorBanner> : null}
          <Button
            label={saving ? 'Saving…' : 'Save changes'}
            size="lg"
            block
            style={styles.button}
            loading={saving}
            disabled={!dirty}
            onPress={form.save}
            testID="schedule-save"
          />
          <Button
            label="Cancel"
            variant="outline"
            size="lg"
            block
            style={styles.button}
            disabled={saving}
            onPress={cancel}
            testID="schedule-cancel"
          />
          {hasDate && !invalid && !errors.form && !saving ? (
            <Button
              label="Clear dates"
              variant="outline"
              size="lg"
              block
              style={styles.button}
              onPress={form.clearDates}
              testID="schedule-clear"
            />
          ) : null}
        </>
      )}
    </TaskScreen>
  );
}

const styles = StyleSheet.create({
  subtitle: { fontSize: 14, lineHeight: 20, color: colors.mutedForeground, marginTop: -8 },
  field: { gap: 8 },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.foreground },
  error: { fontSize: 14, lineHeight: 20, color: colors.destructive },
  hint: { fontSize: 12, lineHeight: 16, color: colors.mutedForeground },
  button: { height: BUTTON_HEIGHT },
});
