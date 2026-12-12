import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { AccessProblem, CheckingAccess } from '../../../components/access/AccessScreens';
import { SelectControl, SelectionSheet, controlStyles } from '../../../components/form/fields';
import { DateField } from '../../../components/task/DateField';
import {
  DiscardChangesDialog,
  ErrorBanner,
  TaskScreen,
  breadcrumbFor,
} from '../../../components/task/TaskScreen';
import { Button } from '../../../components/ui';
import { useBoardRepository } from '../../../data/BoardRepositoryContext';
import { UNASSIGNED, assigneeLabel, currentAssignees } from '../../../domain/assignee';
import {
  DISCARD_SUBTASK_TEXT,
  DISCARD_SUBTASK_TITLE,
  isSubtask,
  subtaskEditMessages,
} from '../../../domain/subtask';
import { SCHEDULE_READER_VIEW } from '../../../domain/taskSchedule';
import { PRIORITY_LABELS, TASK_PRIORITIES, TITLE_MAX_LENGTH, type TaskDetails, type TaskPriority } from '../../../domain/models';
import { useEditTaskForm } from '../../../hooks/useEditTaskForm';
import { useReturnToParent } from '../../../hooks/useReturnToParent';
import { useTaskDetails } from '../../../hooks/useTaskDetails';
import { colors, radius } from '../../../theme/tokens';

const NO_PRIORITY = '__none__';

/**
 * US-11: edit a task's title, description, priority, start date and due date.
 * US-14: the same form edits a subtask (with `updateTask`, which has no parentTaskId, so it stays
 * under its parent), shows its parent, offers Delete subtask, and returns to the parent after saving.
 */
export default function EditTaskScreen() {
  const { taskId, boardId } = useLocalSearchParams<{ taskId: string; boardId: string }>();
  const router = useRouter();
  const { state, retry, recheck } = useTaskDetails(boardId, taskId);
  const returnToParent = useReturnToParent(taskId);

  const leave = () => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/tasks/[taskId]', params: { taskId, boardId } });
  };

  if (state.status === 'ready') {
    const { details } = state;
    const subtask = isSubtask(details.task);
    if (details.isArchived && !subtask) return <ReadOnlyTaskView details={details} onLeave={leave} />;
    // A Reader can't change a subtask: no form, so nothing can be sent.
    if (subtask && !details.canEdit) return <SubtaskReaderView details={details} onLeave={leave} />;
    // A subtask goes back to its parent's subtasks (updateTask can't change its parent), on the
    // parent's own board. Only if the parent can't be read at all, back to the subtask's details.
    const parent = subtask ? details.parent : null;
    return (
      <EditTaskForm
        key={details.task.id}
        details={details}
        onLeave={leave}
        // A refused save is checked as on resume; a refusal replaces this form with the access screen.
        recheckAccess={recheck}
        onDelete={
          subtask
            ? () => router.push({ pathname: '/tasks/[taskId]/delete', params: { taskId, boardId } })
            : undefined
        }
        onSaved={() =>
          // Back to the parent's or the task's details, which read it again from the backend.
          parent
            ? returnToParent(parent.id, parent.boardId || boardId, 'subtaskSaved', { savedSubtaskId: details.task.id })
            : router.dismissTo({ pathname: '/tasks/[taskId]', params: { taskId, boardId, updated: '1' } })
        }
      />
    );
  }

  if (state.status === 'error') return <AccessProblem error={state.error} revoked={state.revoked} onRetry={retry} />;

  // Nothing of the task until the backend has confirmed access, and no action before it.
  return <CheckingAccess />;
}

/** The subtask, its parent, and its status and assignee, as the Edit subtask design shows them. */
function SubtaskContext({ details }: { details: TaskDetails }) {
  const { task, parent } = details;
  return (
    <View style={styles.context} testID="subtask-context">
      <Text style={styles.contextKey} testID="subtask-parent">
        {task.readableId} · Parent: {parent?.readableId ?? 'another board'}
      </Text>
      {parent ? (
        <Text style={styles.hint} numberOfLines={2} testID="subtask-parent-title">
          {parent.title}
        </Text>
      ) : null}
    </View>
  );
}

function statusLine(details: TaskDetails) {
  const assignees = currentAssignees(details.task, details.members)
    .map((a) => assigneeLabel(a.userName))
    .join(', ');
  return `Status: ${details.task.columnName} · Assignee: ${assignees || UNASSIGNED}`;
}

/** US-14: a Reader opening Edit subtask sees the saved subtask and why it can't be changed. */
function SubtaskReaderView({ details, onLeave }: { details: TaskDetails; onLeave: () => void }) {
  const { task, projectName } = details;
  return (
    <TaskScreen
      title="Subtask"
      breadcrumb={breadcrumbFor(projectName, task.readableId)}
      onClose={onLeave}
      testID="subtask-reader-view"
    >
      <SubtaskContext details={details} />
      <Text style={styles.readTitle} testID="task-title">
        {task.title}
      </Text>
      {task.description ? <Text style={styles.readDescription}>{task.description}</Text> : null}
      <Text style={styles.hint}>{statusLine(details)}</Text>
      <View style={styles.note} testID="reader-note">
        <Text style={styles.noteText}>{details.isArchived ? 'Archived project · Read only. Restore it before making changes.' : SCHEDULE_READER_VIEW}</Text>
      </View>
      <Button label="Back" variant="outline" size="lg" block onPress={onLeave} testID="back-button" />
    </TaskScreen>
  );
}

function ReadOnlyTaskView({ details, onLeave }: { details: TaskDetails; onLeave: () => void }) {
  const { task, projectName } = details;
  return (
    <TaskScreen title="Edit task" breadcrumb={breadcrumbFor(projectName, task.readableId)} testID="archived-task-edit-read-only">
      <Text style={styles.readTitle} testID="task-title">{task.title}</Text>
      {task.description ? <Text style={styles.readDescription}>{task.description}</Text> : null}
      <View style={styles.note} testID="reader-note">
        <Text style={styles.noteText}>Archived project · Read only. Restore it before making changes.</Text>
      </View>
      <Button label="Back" variant="outline" size="lg" block onPress={onLeave} testID="back-button" />
    </TaskScreen>
  );
}

function EditTaskForm({
  details,
  onLeave,
  onSaved,
  onDelete,
  recheckAccess,
}: {
  details: TaskDetails;
  onLeave: () => void;
  onSaved: () => void;
  /** Only for a subtask: opens the delete confirmation. */
  onDelete?: () => void;
  recheckAccess: () => Promise<'kept' | 'lost' | 'unverified'>;
}) {
  const repository = useBoardRepository();
  const { task, projectName } = details;
  const subtask = isSubtask(task);
  const form = useEditTaskForm({
    task,
    updateTask: repository.updateTask,
    onSaved,
    recheckAccess,
    messages: subtask ? subtaskEditMessages : undefined,
  });
  const [prioritySheet, setPrioritySheet] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [focused, setFocused] = useState<'title' | 'description' | null>(null);
  const { values, errors, saving } = form;
  const titleLength = values.title.trim().length;

  // Cancel and the close button: leave at once when nothing changed, otherwise ask first.
  const cancel = () => {
    if (saving) return;
    if (form.dirty) setConfirmDiscard(true);
    else onLeave();
  };

  return (
    <TaskScreen
      title={subtask ? 'Edit subtask' : 'Edit task'}
      breadcrumb={breadcrumbFor(projectName, task.readableId)}
      onClose={cancel}
      closeDisabled={saving}
      testID="edit-task-screen"
    >
      {subtask ? <SubtaskContext details={details} /> : errors.form ? <ErrorBanner>{errors.form}</ErrorBanner> : null}

      <View style={styles.field}>
        <Text style={styles.label}>{subtask ? `Title * · Maximum ${TITLE_MAX_LENGTH} characters` : 'Title *'}</Text>
        <TextInput
          value={values.title}
          onChangeText={form.setTitle}
          editable={!saving}
          placeholder="Task title"
          placeholderTextColor={colors.mutedForeground}
          returnKeyType="next"
          accessibilityLabel="Title"
          accessibilityHint={errors.title}
          aria-invalid={!!errors.title}
          onFocus={() => setFocused('title')}
          onBlur={() => setFocused(null)}
          style={[
            controlStyles.control,
            styles.input,
            focused === 'title' && controlStyles.focus,
            !!errors.title && controlStyles.invalid,
            saving && styles.inputDisabled,
          ]}
          testID="title-input"
        />
        {errors.title ? (
          <Text style={styles.error} accessibilityRole="alert" testID="title-error">
            {errors.title}
          </Text>
        ) : null}
        <Text style={[styles.hint, titleLength > TITLE_MAX_LENGTH && styles.hintOver]} testID="title-counter">
          {titleLength} / {TITLE_MAX_LENGTH} characters
        </Text>
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>Description</Text>
        <TextInput
          value={values.description}
          onChangeText={form.setDescription}
          editable={!saving}
          placeholder="Add more detail (optional)"
          placeholderTextColor={colors.mutedForeground}
          multiline
          textAlignVertical="top"
          accessibilityLabel="Description"
          onFocus={() => setFocused('description')}
          onBlur={() => setFocused(null)}
          style={[
            controlStyles.control,
            styles.input,
            styles.textarea,
            focused === 'description' && controlStyles.focus,
            saving && styles.inputDisabled,
          ]}
          testID="description-input"
        />
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>Priority</Text>
        <SelectControl
          label="Priority"
          value={values.priority ? PRIORITY_LABELS[values.priority] : null}
          placeholder="No priority"
          disabled={saving}
          onPress={() => setPrioritySheet(true)}
          testID="priority-select"
        />
      </View>

      <View>
        <View style={styles.dates}>
          <View style={[styles.field, styles.date]}>
            <Text style={styles.label}>Start date</Text>
            <DateField
              label="Start date"
              value={values.startDate}
              onChange={form.setStartDate}
              invalid={!!errors.startDate}
              disabled={saving}
              testID="start-date"
            />
          </View>
          <View style={[styles.field, styles.date]}>
            <Text style={styles.label}>Due date</Text>
            <DateField
              label="Due date"
              value={values.dueDate}
              onChange={form.setDueDate}
              invalid={!!errors.dueDate}
              disabled={saving}
              testID="due-date"
            />
          </View>
        </View>
        {errors.startDate ? (
          <Text style={[styles.error, styles.dateError]} accessibilityRole="alert" testID="start-date-error">
            {errors.startDate}
          </Text>
        ) : null}
        {errors.dueDate ? (
          <Text style={[styles.error, styles.dateError]} accessibilityRole="alert" testID="due-date-error">
            {errors.dueDate}
          </Text>
        ) : null}
        <Text style={[styles.hint, styles.requiredNote]}>Only Title is required.</Text>
      </View>

      {subtask ? (
        <Text style={styles.hint} testID="subtask-status-line">
          {statusLine(details)}
        </Text>
      ) : null}

      {/* Edit subtask design: the failure sits right above Save, which tries again. */}
      {subtask && errors.form ? <ErrorBanner>{errors.form}</ErrorBanner> : null}

      <View style={styles.actions}>
        <Button
          label="Cancel"
          variant="outline"
          size="lg"
          style={styles.action}
          disabled={saving}
          onPress={cancel}
          testID="cancel-button"
        />
        <Button
          label={form.checkingAccess ? 'Checking access…' : saving ? 'Saving…' : 'Save changes'}
          size="lg"
          style={styles.action}
          loading={saving}
          disabled={!form.dirty}
          onPress={form.save}
          testID="save-button"
        />
      </View>

      {onDelete ? (
        <Button
          label="Delete subtask"
          variant="outline"
          size="lg"
          block
          disabled={saving}
          onPress={onDelete}
          testID="delete-subtask-button"
        />
      ) : null}

      <SelectionSheet
        visible={prioritySheet}
        title="Priority"
        testID="priority-sheet"
        selectedKey={values.priority ?? NO_PRIORITY}
        options={[
          { key: NO_PRIORITY, label: 'No priority' },
          ...TASK_PRIORITIES.map((p) => ({ key: p, label: PRIORITY_LABELS[p] })),
        ]}
        onSelect={(key) => {
          form.setPriority(key === NO_PRIORITY ? null : (key as TaskPriority));
          setPrioritySheet(false);
        }}
        onClose={() => setPrioritySheet(false)}
      />
      <DiscardChangesDialog
        visible={confirmDiscard}
        title={subtask ? DISCARD_SUBTASK_TITLE : undefined}
        text={subtask ? DISCARD_SUBTASK_TEXT : undefined}
        onKeepEditing={() => setConfirmDiscard(false)}
        onDiscard={() => {
          setConfirmDiscard(false);
          onLeave();
        }}
      />
    </TaskScreen>
  );
}

const styles = StyleSheet.create({
  field: { gap: 8 },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.foreground },
  input: { fontSize: 16, color: colors.foreground, paddingVertical: 10 },
  inputDisabled: { color: colors.mutedForeground },
  textarea: { minHeight: 64, borderRadius: radius.md },
  hint: { fontSize: 12, lineHeight: 16, color: colors.mutedForeground },
  hintOver: { color: colors.destructive },
  error: { fontSize: 14, lineHeight: 20, color: colors.destructive },
  dates: { flexDirection: 'row', gap: 8 },
  date: { flex: 1 },
  dateError: { marginTop: 8 },
  requiredNote: { marginTop: 12 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 4 },
  action: { flex: 1 },
  state: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 48 },
  context: { gap: 4 },
  contextKey: { fontSize: 14, lineHeight: 20, color: colors.mutedForeground },
  readTitle: { fontSize: 20, lineHeight: 26, fontWeight: '700', color: colors.foreground },
  readDescription: { fontSize: 15, lineHeight: 22, color: colors.mutedForeground },
  note: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.muted,
  },
  noteText: { fontSize: 14, lineHeight: 20, color: colors.foreground },
});
