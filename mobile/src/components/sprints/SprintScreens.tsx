import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  addTasksToSprintRequest,
  closeSprintRequest,
  createSprintRequest,
  deleteSprintRequest,
  removeTasksFromSprintRequest,
  sprintErrorMessage,
  startSprintRequest,
  type Sprint,
  type SprintResultTask,
} from '../../api/sprints';
import { sprintBacklogRequest, type BacklogPageNode } from '../../api/backlog';
import { CardButton, StatusNote } from '../projects/ProjectParts';
import { Field, controlStyles } from '../form/fields';
import { ErrorBanner, SuccessBanner, TaskScreen } from '../task/TaskScreen';
import { Button, Skeleton } from '../ui';
import { sprintCompletionCounts, sprintDateRange, sprintDurationLabel, taskStatusLabel, validateSprintDuration, validateSprintName } from '../../domain/sprints';
import { colors, radius, touchTarget } from '../../theme/tokens';
import { useBoardSprints } from '../../hooks/useBoardSprints';

const plural = (count: number, singular: string, multiple = `${singular}s`) => `${count} ${count === 1 ? singular : multiple}`;

function useSprintRouteParams() {
  const params = useLocalSearchParams<{ boardId: string; sprintId?: string }>();
  return { boardId: params.boardId ?? '', sprintId: params.sprintId ?? '' };
}

function BackButton({ boardId, label = 'Back to sprints' }: { boardId: string; label?: string }) {
  const router = useRouter();
  return (
    <Button
      label={label}
      variant="outline"
      size="lg"
      block
      onPress={() => router.canGoBack() ? router.back() : router.replace({ pathname: '/sprints/[boardId]', params: { boardId } })}
      testID="back-to-sprints"
    />
  );
}

function LoadProblem({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <>
      <ErrorBanner>{message}</ErrorBanner>
      <Button label="Try again" size="lg" block onPress={onRetry} testID="sprints-retry" />
    </>
  );
}

function SprintCard({
  sprint,
  onOpen,
  onStart,
  onClose,
  owner,
  canStart,
}: {
  sprint: Sprint;
  onOpen: () => void;
  onStart: () => void;
  onClose: () => void;
  owner: boolean;
  canStart: boolean;
}) {
  const range = sprintDateRange(sprint.startDate, sprint.endDate);
  const duration = sprintDurationLabel(sprint.durationDays);
  const detail = sprint.status === 'PLANNED'
    ? `${duration} · Dates not set · ${plural(sprint.tasks.length, 'task')}`
    : sprint.status === 'CLOSED'
      ? `${duration} · ${range ?? 'Dates unavailable'} · ${plural(sprint.finishedTasks.length + sprint.unfinishedTasks.length, 'task')} · ${sprint.finishedTasks.length} finished / ${sprint.unfinishedTasks.length} unfinished`
      : `${duration} · ${range ?? 'Dates unavailable'} · ${plural(sprint.tasks.length, 'task')}`;
  const title = `${sprint.name} · ${sprint.status === 'PLANNED' ? 'Planned' : sprint.status === 'ACTIVE' ? 'Active' : 'Closed'}`;
  return (
    <View style={styles.sprintCard} testID={`sprint-card-${sprint.id}`}>
      <Text style={styles.cardTitle} accessibilityRole="header">{title}</Text>
      <Text style={styles.meta}>{detail}</Text>
      <CardButton
        label={sprint.status === 'PLANNED' ? 'View plan' : sprint.status === 'ACTIVE' ? 'View sprint' : 'View summary'}
        accessibilityLabel={`${sprint.status === 'CLOSED' ? 'View summary for' : 'Open'} ${sprint.name}`}
        onPress={onOpen}
        testID={`open-sprint-${sprint.id}`}
      />
      {owner && sprint.status === 'PLANNED' ? (
        <Button label="Start sprint" variant="outline" size="lg" block disabled={!canStart} onPress={onStart} testID={`start-sprint-${sprint.id}`} />
      ) : null}
      {owner && sprint.status === 'ACTIVE' ? (
        <Button label="Close sprint" variant="outline" size="lg" block onPress={onClose} testID={`close-sprint-${sprint.id}`} />
      ) : null}
    </View>
  );
}

export function SprintListScreen() {
  const { boardId } = useSprintRouteParams();
  const router = useRouter();
  const { state, retry, refresh } = useBoardSprints(boardId);
  const { created, started, startedRange, deleted } = useLocalSearchParams<{ created?: string; started?: string; startedRange?: string; deleted?: string }>();

  if (state.status === 'loading') {
    return (
      <TaskScreen title="Sprints" testID="sprints-loading">
        <Text style={styles.meta}>Loading this board&apos;s sprints...</Text>
        <Skeleton width="100%" height={96} />
      </TaskScreen>
    );
  }
  if (state.status === 'error') {
    return <TaskScreen title="Sprints" testID="sprints-error"><LoadProblem message={state.message} onRetry={retry} /><BackButton boardId={boardId} label="Back to board" /></TaskScreen>;
  }

  const { board, project } = state.workspace;
  const owner = project.role === 'OWNER';
  const mutable = owner && !project.isArchived;
  const active = board.sprints.find((sprint) => sprint.status === 'ACTIVE');
  const planned = board.sprints.filter((sprint) => sprint.status === 'PLANNED');
  const closed = board.sprints.filter((sprint) => sprint.status === 'CLOSED');
  const open = (sprint: Sprint) => router.push({ pathname: '/sprints/[boardId]/detail', params: { boardId, sprintId: sprint.id } });
  const notice = typeof created === 'string'
    ? `${created} created · Planned. Add work from the backlog.`
    : typeof started === 'string'
      ? `${started} started · ${typeof startedRange === 'string' ? startedRange : sprintDateRange(board.sprints.find((s) => s.name === started)?.startDate ?? null, board.sprints.find((s) => s.name === started)?.endDate ?? null) ?? 'Dates saved by the server.'}`
      : typeof deleted === 'string'
        ? `${deleted} deleted. Its tasks are available in the backlog.`
        : null;

  return (
    <TaskScreen
      title="Sprints"
      breadcrumb={`${project.name} / ${board.name}`}
      refreshing={state.refreshing}
      onRefresh={() => { void refresh(); }}
      testID="sprints-screen"
    >
      {notice ? <StatusNote announce testID="sprint-success-notice">{notice}</StatusNote> : null}
      {project.isArchived ? <StatusNote testID="sprint-archived-note">Archived project · Read only. The Owner can restore it to allow changes.</StatusNote> : null}
      {!mutable && !project.isArchived ? <StatusNote testID="sprint-role-note">{project.role === 'WRITER' ? 'Writer view · You can plan tasks, but only the Owner can create, start, close or delete sprints.' : 'Reader view · Sprints and saved results are read only.'}</StatusNote> : null}
      {board.sprints.length === 0 ? (
        <StatusNote testID="sprints-empty">No sprints yet. Create one, then plan work from the backlog.</StatusNote>
      ) : null}
      {active ? <SprintCard sprint={active} onOpen={() => open(active)} onStart={() => undefined} onClose={() => router.push({ pathname: '/sprints/[boardId]/close', params: { boardId, sprintId: active.id } })} owner={mutable} canStart={false} /> : null}
      {planned.map((sprint) => (
        <SprintCard
          key={sprint.id}
          sprint={sprint}
          onOpen={() => open(sprint)}
          onStart={() => router.push({ pathname: '/sprints/[boardId]/start', params: { boardId, sprintId: sprint.id } })}
          onClose={() => undefined}
          owner={mutable}
          canStart={!active}
        />
      ))}
      {closed.map((sprint) => <SprintCard key={sprint.id} sprint={sprint} onOpen={() => open(sprint)} onStart={() => undefined} onClose={() => undefined} owner={false} canStart={false} />)}
      {mutable ? (
        <Button label="Create sprint" size="lg" block onPress={() => router.push({ pathname: '/sprints/[boardId]/create', params: { boardId } })} testID="create-sprint" />
      ) : null}
      {mutable && !active && planned.length > 0 ? (
        <Button label="Plan sprint" variant="outline" size="lg" block onPress={() => open(planned[0])} testID="plan-sprint" />
      ) : null}
      <BackButton boardId={boardId} label="Back to board" />
    </TaskScreen>
  );
}

export function CreateSprintScreen() {
  const { boardId } = useSprintRouteParams();
  const router = useRouter();
  const { state, retry } = useBoardSprints(boardId);
  const [name, setName] = useState('');
  const [duration, setDuration] = useState('14');
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const nameError = submitted ? validateSprintName(name) : null;
  const durationError = submitted ? validateSprintDuration(duration) : null;

  if (state.status === 'loading') return <TaskScreen title="Create sprint" testID="sprint-create-loading"><Text style={styles.meta}>Loading board...</Text><Skeleton width="100%" height={48} /></TaskScreen>;
  if (state.status === 'error') return <TaskScreen title="Create sprint"><LoadProblem message={state.message} onRetry={retry} /><BackButton boardId={boardId} /></TaskScreen>;
  const { board, project } = state.workspace;
  if (project.role !== 'OWNER' || project.isArchived) {
    return <TaskScreen title="Create sprint" breadcrumb={`${project.name} / ${board.name}`}><StatusNote>{project.isArchived ? 'This project is archived. Restore it to create a sprint.' : 'Only the project Owner can create a sprint.'}</StatusNote><BackButton boardId={boardId} /></TaskScreen>;
  }

  const submit = async () => {
    setSubmitted(true);
    setServerError(null);
    const invalidName = validateSprintName(name);
    const invalidDuration = validateSprintDuration(duration);
    if (invalidName || invalidDuration || saving) return;
    setSaving(true);
    try {
      const createdSprint = await createSprintRequest({ boardId: board.id, name: name.trim(), durationDays: Number(duration.trim()) });
      router.replace({ pathname: '/sprints/[boardId]', params: { boardId, created: createdSprint.name } });
    } catch (error) {
      setServerError(sprintErrorMessage(error));
      setSaving(false);
    }
  };

  return (
    <TaskScreen title="Create sprint" breadcrumb={`${project.name} / ${board.name}`} avoidKeyboardOnAndroid testID="create-sprint-screen">
      <Field label="Sprint name" required error={nameError} errorTestID="sprint-name-error">
        <TextInput value={name} onChangeText={(value) => { setName(value); setServerError(null); }} maxLength={140} returnKeyType="next" autoCapitalize="sentences" accessibilityLabel="Sprint name" style={[controlStyles.control, styles.input, nameError ? controlStyles.invalid : null]} testID="sprint-name-input" />
      </Field>
      <Field label="Duration in days" required error={durationError} errorTestID="sprint-duration-error">
        <TextInput value={duration} onChangeText={(value) => { setDuration(value); setServerError(null); }} keyboardType="number-pad" inputMode="numeric" maxLength={3} returnKeyType="done" accessibilityLabel="Duration in days" style={[controlStyles.control, styles.input, durationError ? controlStyles.invalid : null]} testID="sprint-duration-input" />
      </Field>
      <Text style={styles.meta}>1–30 days · 14 days = 2 weeks</Text>
      <StatusNote>Dates are set when you start the sprint.</StatusNote>
      {serverError ? <ErrorBanner>{serverError}</ErrorBanner> : null}
      <Button label={saving ? 'Creating...' : 'Create sprint'} size="lg" block loading={saving} onPress={() => void submit()} testID="submit-create-sprint" />
      <Button label="Cancel" variant="outline" size="lg" block disabled={saving} onPress={() => router.canGoBack() ? router.back() : router.replace({ pathname: '/sprints/[boardId]', params: { boardId } })} testID="cancel-create-sprint" />
    </TaskScreen>
  );
}

function sprintFor(workspace: { board: { sprints: Sprint[] } }, sprintId: string) {
  return workspace.board.sprints.find((sprint) => sprint.id === sprintId) ?? null;
}

function SprintTaskRow({ task, action, selected, disabled, onPress }: {
  task: { id: string; readableId: string; title: string; status: string; storyPoints?: number | null };
  action?: string;
  selected?: boolean;
  disabled?: boolean;
  onPress?: () => void;
}) {
  return (
    <View style={styles.taskRow}>
      <View style={styles.taskText}>
        <Text style={styles.taskTitle}>{task.readableId} · {task.title}</Text>
        <Text style={styles.meta}>{taskStatusLabel(task.status)}{task.storyPoints == null ? '' : ` · ${plural(task.storyPoints, 'point')}`}</Text>
      </View>
      {action && onPress ? (
        <Button label={action} variant="outline" size="sm" disabled={disabled} onPress={onPress} testID={`task-action-${task.id}`} />
      ) : selected !== undefined && onPress ? (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={`Select ${task.readableId}, ${task.title}`}
          accessibilityState={{ checked: selected, disabled: !!disabled }}
          disabled={disabled}
          onPress={onPress}
          style={[styles.checkbox, selected && styles.checkboxSelected]}
          testID={`select-task-${task.id}`}
        >
          <Text style={styles.checkboxText}>{selected ? 'Selected' : 'Select'}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function ResultList({ title, tasks }: { title: string; tasks: SprintResultTask[] }) {
  return (
    <View style={styles.resultCard} testID={`result-${title.toLowerCase().replaceAll(' ', '-')}`}>
      <Text style={styles.cardTitle}>{title} · {tasks.length}</Text>
      {tasks.length === 0 ? <Text style={styles.meta}>No tasks.</Text> : tasks.map((task) => (
        <Text style={styles.resultTask} key={task.id}>{task.readableId} {task.title} · {taskStatusLabel(task.status)}</Text>
      ))}
    </View>
  );
}

export function SprintDetailScreen() {
  const { boardId, sprintId } = useSprintRouteParams();
  const router = useRouter();
  const { state, retry, refresh } = useBoardSprints(boardId);
  const [storedBacklog, setStoredBacklog] = useState<{ key: string; status: 'loading' } | { key: string; status: 'error'; message: string } | { key: string; status: 'ready'; page: BacklogPageNode }>({ key: '', status: 'loading' });
  const [selection, setSelection] = useState<{ key: string; items: BacklogPageNode['items'] }>({ key: '', items: [] });
  const [backlogPageState, setBacklogPageState] = useState<{ key: string; page: number }>({ key: '', page: 1 });
  const [updatedSprintTasks, setUpdatedSprintTasks] = useState<{ key: string; tasks: Sprint['tasks'] } | null>(null);
  const [removingTask, setRemovingTask] = useState<Sprint['tasks'][number] | null>(null);
  const [conflict, setConflict] = useState<{ taskId: string; sprintName: string } | null>(null);
  const [pending, setPending] = useState<'add' | 'remove' | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [backlogReload, setBacklogReload] = useState(0);

  const sprint = state.status === 'ready' ? sprintFor(state.workspace, sprintId) : null;
  const projectId = state.status === 'ready' ? state.workspace.project.id : '';
  const workspace = state.status === 'ready' ? state.workspace : null;
  const sprintStatus = sprint?.status;
  const planningKey = `${projectId}:${boardId}:${sprintId}`;
  const selectedPage = backlogPageState.key === planningKey ? backlogPageState.page : 1;
  const backlogRequestKey = `${planningKey}:${selectedPage}:${backlogReload}`;
  const backlog = storedBacklog.key === backlogRequestKey ? storedBacklog : { key: backlogRequestKey, status: 'loading' as const };
  const selectedTasks = selection.key === planningKey ? selection.items : [];
  const selectedIds = selectedTasks.map((task) => task.id);
  const updateSelectedTasks = (update: (items: BacklogPageNode['items']) => BacklogPageNode['items']) => setSelection((current) => {
    const items = current.key === planningKey ? current.items : [];
    return { key: planningKey, items: update(items) };
  });
  useEffect(() => {
    if (!projectId || !sprintId || !sprintStatus || sprintStatus === 'CLOSED') return;
    let active = true;
    sprintBacklogRequest(projectId, boardId, selectedPage).then(
      (page) => {
        if (!active) return;
        if (page.totalPages === 0 && selectedPage !== 1) {
          setBacklogPageState({ key: planningKey, page: 1 });
          return;
        }
        if (page.totalPages > 0 && selectedPage > page.totalPages) {
          setBacklogPageState({ key: planningKey, page: page.totalPages });
          return;
        }
        setStoredBacklog({ key: backlogRequestKey, status: 'ready', page });
      },
      (error: unknown) => { if (active) setStoredBacklog({ key: backlogRequestKey, status: 'error', message: sprintErrorMessage(error) }); },
    );
    return () => { active = false; };
  }, [boardId, backlogRequestKey, planningKey, projectId, selectedPage, sprintId, sprintStatus, workspace]);

  if (state.status === 'loading') return <TaskScreen title="Sprint" testID="sprint-detail-loading"><Text style={styles.meta}>Loading sprint...</Text><Skeleton width="100%" height={88} /></TaskScreen>;
  if (state.status === 'error') return <TaskScreen title="Sprint"><LoadProblem message={state.message} onRetry={retry} /><BackButton boardId={boardId} /></TaskScreen>;
  const { board, project } = state.workspace;
  if (!sprint) return <TaskScreen title="Sprint unavailable" breadcrumb={`${project.name} / ${board.name}`}><StatusNote>This sprint may have been deleted or moved.</StatusNote><Button label="Try again" size="lg" block onPress={retry} /><BackButton boardId={boardId} /></TaskScreen>;

  const owner = project.role === 'OWNER';
  const canEditTasks = (owner || project.role === 'WRITER') && !project.isArchived && sprint.status !== 'CLOSED';
  const ownerCanChange = owner && !project.isArchived;
  const activeSprint = board.sprints.find((item) => item.status === 'ACTIVE');
  const isAnotherSprintActive = !!activeSprint && activeSprint.id !== sprint.id;
  const sprintTasks = updatedSprintTasks?.key === planningKey ? updatedSprintTasks.tasks : sprint.tasks;
  const conflictSprint = conflict ? board.sprints.find((item) => item.id !== sprint.id && item.name === conflict.sprintName) : null;

  const setPage = (page: number) => {
    setNotice(null);
    setConflict(null);
    setBacklogPageState({ key: planningKey, page });
  };

  const planTasks = async () => {
    if (selectedIds.length === 0 || selectedIds.length > 100 || pending) return;
    setPending('add'); setNotice(null); setConflict(null);
    try {
      const result = await addTasksToSprintRequest(sprint.id, selectedIds);
      setUpdatedSprintTasks({ key: planningKey, tasks: result.tasks });
      setSelection({ key: planningKey, items: [] });
      setNotice({ tone: 'success', text: 'Tasks added to the sprint.' });
      if (await refresh()) setUpdatedSprintTasks(null);
      setBacklogReload((value) => value + 1);
    } catch (error) {
      setNotice({ tone: 'error', text: sprintErrorMessage(error) });
      const match = /^([^\s]+) is already in sprint '(.+)'\. Remove it from that sprint first\.$/.exec(sprintErrorMessage(error));
      if (match) setConflict({ taskId: match[1], sprintName: match[2] });
      void refresh();
      setBacklogReload((value) => value + 1);
    } finally { setPending(null); }
  };

  const removeTask = async () => {
    const task = removingTask;
    if (!task) return;
    if (pending) return;
    setPending('remove'); setNotice(null);
    try {
      const result = await removeTasksFromSprintRequest(sprint.id, [task.id]);
      setUpdatedSprintTasks({ key: planningKey, tasks: result.tasks });
      setRemovingTask(null);
      setNotice({ tone: 'success', text: 'Task returned to the backlog. Its status and other task details were preserved.' });
      if (await refresh()) setUpdatedSprintTasks(null);
      setBacklogReload((value) => value + 1);
    } catch (error) {
      setNotice({ tone: 'error', text: sprintErrorMessage(error) });
      void refresh();
      setBacklogReload((value) => value + 1);
    } finally { setPending(null); }
  };

  const openStart = () => router.push({ pathname: '/sprints/[boardId]/start', params: { boardId, sprintId: sprint.id } });
  const openClose = () => router.push({ pathname: '/sprints/[boardId]/close', params: { boardId, sprintId: sprint.id } });
  const openDelete = () => router.push({ pathname: '/sprints/[boardId]/delete', params: { boardId, sprintId: sprint.id } });
  const dateRange = sprintDateRange(sprint.startDate, sprint.endDate);

  return (
    <TaskScreen title="Sprint planning" breadcrumb={`${project.name} / ${board.name}`} refreshing={state.refreshing} onRefresh={() => { void refresh(); setBacklogReload((value) => value + 1); }} testID="sprint-detail-screen">
      <StatusNote testID="sprint-status">{`${sprint.name} · ${sprint.status} · ${sprint.status === 'PLANNED' ? `${sprintDurationLabel(sprint.durationDays)} · Dates not set` : dateRange ?? 'Dates unavailable'} · ${plural(sprintTasks.length, 'task')}`}</StatusNote>
      {project.isArchived ? <StatusNote>Archived project · Read only. The Owner can restore it to allow changes.</StatusNote> : null}

      {conflict ? (
        <>
          <ErrorBanner>{`Nothing added. ${conflict.taskId} is already in ${conflict.sprintName}. Remove it there first.`}</ErrorBanner>
          <View style={styles.resultCard} testID="sprint-conflict-selection">
            <Text style={styles.cardTitle}>{`Selection kept · ${plural(selectedTasks.length, 'item')}`}</Text>
            {selectedTasks.map((task) => <Text style={styles.resultTask} key={task.id}>{task.readableId} {task.title}</Text>)}
          </View>
          {conflictSprint ? <Button label={`View ${conflictSprint.name}`} size="lg" block onPress={() => router.push({ pathname: '/sprints/[boardId]/detail', params: { boardId, sprintId: conflictSprint.id } })} testID="view-conflicting-sprint" /> : <StatusNote>The other sprint is no longer available on this board. Refresh the sprint list before retrying.</StatusNote>}
          <Button label="Back to planning" variant="outline" size="lg" block onPress={() => { setConflict(null); setNotice(null); }} testID="back-from-sprint-conflict" />
        </>
      ) : sprint.status === 'CLOSED' ? (
        <>
          <StatusNote announce testID="sprint-result-saved">{`Sprint result saved · ${sprint.finishedTasks.length} finished / ${sprint.unfinishedTasks.length} unfinished`}</StatusNote>
          <ResultList title="Finished" tasks={sprint.finishedTasks} />
          <ResultList title="Returned to backlog" tasks={sprint.unfinishedTasks} />
          <Text style={styles.meta}>Saved membership at closure. Task details show their current status.</Text>
        </>
      ) : removingTask ? (
        <>
          <Text style={styles.sectionTitle}>{`Remove from ${sprint.name}?`}</Text>
          <StatusNote>{`${removingTask.readableId} · ${removingTask.title}`}</StatusNote>
          <Text style={styles.bodyText}>This item returns to the backlog. Its status and story points stay the same.</Text>
          {notice?.tone === 'error' ? <ErrorBanner>{notice.text}</ErrorBanner> : null}
          <Button label={pending === 'remove' ? 'Removing...' : 'Remove from sprint'} size="lg" block loading={pending === 'remove'} disabled={pending !== null || !canEditTasks} onPress={() => void removeTask()} testID="confirm-remove-sprint-task" />
          <Button label="Keep in sprint" variant="outline" size="lg" block disabled={pending !== null} onPress={() => { setRemovingTask(null); setNotice(null); }} testID="cancel-remove-sprint-task" />
        </>
      ) : (
        <>
          {notice ? notice.tone === 'success' ? <SuccessBanner>{notice.text}</SuccessBanner> : <ErrorBanner>{notice.text}</ErrorBanner> : null}
          <Text style={styles.sectionTitle}>Sprint tasks</Text>
          {sprintTasks.length === 0 ? <StatusNote testID="sprint-no-tasks">No tasks in this sprint yet.</StatusNote> : null}
          {sprintTasks.map((task) => (
            <SprintTaskRow key={task.id} task={task} action={canEditTasks ? 'Remove' : undefined} disabled={pending !== null} onPress={canEditTasks ? () => { setRemovingTask(task); setNotice(null); } : undefined} />
          ))}
          <Text style={styles.sectionTitle}>Backlog · Available to plan</Text>
          {backlog.status === 'loading' ? <StatusNote>Loading backlog...</StatusNote> : null}
          {backlog.status === 'error' ? <><ErrorBanner>{backlog.message}</ErrorBanner><Button label="Retry backlog" variant="outline" size="lg" block onPress={() => setBacklogReload((value) => value + 1)} /></> : null}
          {backlog.status === 'ready' && backlog.page.totalCount === 0 ? <StatusNote testID="sprint-backlog-empty">No unassigned backlog items on this board.</StatusNote> : null}
          {backlog.status === 'ready' && backlog.page.totalCount > 0 ? <Text style={styles.meta} testID="sprint-backlog-page">{`Backlog · ${(backlog.page.page - 1) * backlog.page.pageSize + 1}–${Math.min(backlog.page.page * backlog.page.pageSize, backlog.page.totalCount)} of ${backlog.page.totalCount} items · Page ${backlog.page.page} of ${backlog.page.totalPages}`}</Text> : null}
          {backlog.status === 'ready' && backlog.page.totalCount > 0 && backlog.page.items.length === 0 ? <StatusNote>No tasks are on this page. Refresh the backlog or go to a previous page.</StatusNote> : null}
          {backlog.status === 'ready' ? backlog.page.items.map((task) => (
            <SprintTaskRow
              key={task.id}
              task={task}
              selected={canEditTasks ? selectedIds.includes(task.id) : undefined}
              disabled={pending !== null || !canEditTasks}
              onPress={canEditTasks ? () => updateSelectedTasks((items) => items.some((item) => item.id === task.id)
                ? items.filter((item) => item.id !== task.id)
                : items.length < 100 ? [...items, task] : items) : undefined}
            />
          )) : null}
          {selectedTasks.length > 0 ? <View style={styles.resultCard} testID="sprint-selection-summary">
            <Text style={styles.cardTitle}>{`Selected: ${plural(selectedTasks.length, 'item')} · up to 100 per batch`}</Text>
            {selectedTasks.map((task) => <Text style={styles.resultTask} key={task.id}>{task.readableId} {task.title}</Text>)}
          </View> : <StatusNote testID="sprint-selection-count">Selected: 0 items · up to 100 per batch</StatusNote>}
          {backlog.status === 'ready' && backlog.page.hasPreviousPage ? <Button label="Previous page" variant="outline" size="lg" block disabled={pending !== null} onPress={() => setPage(backlog.page.page - 1)} testID="previous-sprint-backlog-page" /> : null}
          {backlog.status === 'ready' && backlog.page.hasNextPage ? <Button label="Next page" variant="outline" size="lg" block disabled={pending !== null} onPress={() => setPage(backlog.page.page + 1)} testID="next-sprint-backlog-page" /> : null}
          {canEditTasks ? <Button label={pending === 'add' ? 'Adding tasks...' : `Add selected tasks (${selectedIds.length})`} size="lg" block loading={pending === 'add'} disabled={selectedIds.length === 0 || pending !== null} onPress={() => void planTasks()} testID="add-sprint-tasks" /> : <StatusNote testID="sprint-read-only">{project.role === 'READER' ? 'Reader view · Sprint tasks are read only.' : 'Only project members with planning access can change sprint tasks.'}</StatusNote>}
        </>
      )}

      {!conflict && !removingTask && sprint.status === 'PLANNED' && ownerCanChange ? (
        <>
          <Button label="Start sprint" size="lg" block disabled={isAnotherSprintActive} onPress={openStart} testID="open-start-sprint" />
          {isAnotherSprintActive ? <StatusNote>{`${activeSprint.name} is active on this board. Close it before starting this sprint.`}</StatusNote> : null}
          <Button label="Delete sprint" variant="outline" size="lg" block onPress={openDelete} testID="open-delete-sprint" />
        </>
      ) : null}
      {!conflict && !removingTask && sprint.status === 'ACTIVE' && ownerCanChange ? <><Button label="Close sprint" size="lg" block onPress={openClose} testID="open-close-sprint" /><Button label="Delete sprint" variant="outline" size="lg" block onPress={openDelete} testID="open-delete-sprint" /></> : null}
      {!conflict && !removingTask && sprint.status === 'CLOSED' ? <Text style={styles.meta}>Closed {sprint.closedAt ? formatClosedAt(sprint.closedAt) : ''}</Text> : null}
      <BackButton boardId={boardId} />
    </TaskScreen>
  );
}

function formatClosedAt(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export function StartSprintScreen() {
  const { boardId, sprintId } = useSprintRouteParams();
  const router = useRouter();
  const { state, retry, refresh } = useBoardSprints(boardId);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (state.status === 'loading') return <TaskScreen title="Start sprint" testID="start-sprint-loading"><Text style={styles.meta}>Loading sprint...</Text><Skeleton width="100%" height={88} /></TaskScreen>;
  if (state.status === 'error') return <TaskScreen title="Start sprint"><LoadProblem message={state.message} onRetry={retry} /><BackButton boardId={boardId} /></TaskScreen>;
  const { board, project } = state.workspace;
  const sprint = sprintFor(state.workspace, sprintId);
  if (!sprint) return <TaskScreen title="Sprint unavailable"><StatusNote>This sprint may have been deleted.</StatusNote><BackButton boardId={boardId} /></TaskScreen>;
  const active = board.sprints.find((item) => item.status === 'ACTIVE');
  const ownerCanStart = project.role === 'OWNER' && !project.isArchived && sprint.status === 'PLANNED';
  const canConfirmStart = ownerCanStart && !active;
  const begin = async () => {
    if (!canConfirmStart || pending) return;
    setPending(true); setError(null);
    try {
      const startedSprint = await startSprintRequest(sprint.id);
      const range = sprintDateRange(startedSprint.startDate, startedSprint.endDate);
      router.replace({ pathname: '/sprints/[boardId]', params: { boardId, started: startedSprint.name, ...(range ? { startedRange: range } : {}) } });
    } catch (failure) { setError(sprintErrorMessage(failure)); setPending(false); void refresh(); }
  };
  return (
    <TaskScreen title={`Start ${sprint.name}?`} breadcrumb={`${board.name} · ${sprint.status} · ${sprint.durationDays} days`} testID="start-sprint-screen">
      {project.isArchived ? <StatusNote>Archived project · This sprint cannot be started.</StatusNote> : active && active.id !== sprint.id ? <StatusNote>{`${active.name} is still active on this board. Close it before starting ${sprint.name}.`}</StatusNote> : <StatusNote>{`Starts today for ${sprint.durationDays} days. The saved start and end dates appear after confirmation.`}</StatusNote>}
      <Text style={styles.bodyText}>Existing tasks and their statuses stay as they are.</Text>
      {error ? <ErrorBanner>{error}</ErrorBanner> : null}
      {active && active.id !== sprint.id ? <Button label={`View ${active.name}`} size="lg" block onPress={() => router.replace({ pathname: '/sprints/[boardId]/detail', params: { boardId, sprintId: active.id } })} testID="view-active-sprint" /> : null}
      {canConfirmStart ? <Button label={pending ? 'Starting...' : 'Start sprint'} size="lg" block loading={pending} onPress={() => void begin()} testID="confirm-start-sprint" /> : null}
      {!ownerCanStart && !active ? <StatusNote>{project.isArchived ? 'Restore the project before making changes.' : project.role === 'OWNER' ? `This sprint is ${sprint.status.toLowerCase()} and cannot be started.` : 'Only the project Owner can start a sprint.'}</StatusNote> : null}
      <Button label={active && active.id !== sprint.id ? 'Back to sprints' : 'Keep planned'} variant="outline" size="lg" block disabled={pending} onPress={() => router.canGoBack() ? router.back() : router.replace({ pathname: '/sprints/[boardId]', params: { boardId } })} testID="cancel-start-sprint" />
    </TaskScreen>
  );
}

export function CloseSprintScreen() {
  const { boardId, sprintId } = useSprintRouteParams();
  const router = useRouter();
  const { state, retry, refresh } = useBoardSprints(boardId);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Awaited<ReturnType<typeof closeSprintRequest>> | null>(null);
  if (result) {
    return (
      <TaskScreen title={`${result.name} · Closed`} breadcrumb="Sprint result saved" testID="closed-sprint-result">
        <StatusNote announce>{`Sprint result saved · ${result.finishedTasks.length} finished / ${result.unfinishedTasks.length} unfinished`}</StatusNote>
        {result.closedAt ? <Text style={styles.meta}>Closed {formatClosedAt(result.closedAt)}</Text> : null}
        <ResultList title="Finished" tasks={result.finishedTasks} />
        <ResultList title="Returned to backlog" tasks={result.unfinishedTasks} />
        <Text style={styles.meta}>Unfinished tasks returned to the backlog. Their statuses and columns were preserved.</Text>
        <Button label="View sprint history" size="lg" block onPress={() => router.replace({ pathname: '/sprints/[boardId]/detail', params: { boardId, sprintId } })} testID="view-closed-sprint-history" />
        <Button label="Back to sprints" variant="outline" size="lg" block onPress={() => router.replace({ pathname: '/sprints/[boardId]', params: { boardId } })} testID="closed-back-to-sprints" />
      </TaskScreen>
    );
  }
  if (state.status === 'loading') return <TaskScreen title="Close sprint" testID="close-sprint-loading"><Text style={styles.meta}>Loading sprint...</Text><Skeleton width="100%" height={88} /></TaskScreen>;
  if (state.status === 'error') return <TaskScreen title="Close sprint"><LoadProblem message={state.message} onRetry={retry} /><BackButton boardId={boardId} /></TaskScreen>;
  const { board, project } = state.workspace;
  const sprint = sprintFor(state.workspace, sprintId);
  if (!sprint) return <TaskScreen title="Sprint unavailable"><StatusNote>This sprint may have been deleted.</StatusNote><BackButton boardId={boardId} /></TaskScreen>;
  const counts = sprintCompletionCounts(sprint.tasks);
  const canClose = project.role === 'OWNER' && !project.isArchived && sprint.status === 'ACTIVE';
  const close = async () => {
    if (!canClose || pending) return;
    setPending(true); setError(null);
    try {
      const saved = await closeSprintRequest(sprint.id);
      setResult(saved);
      void refresh();
    } catch (failure) { setError(sprintErrorMessage(failure)); setPending(false); void refresh(); }
  };
  return (
    <TaskScreen title={`Close ${sprint.name}?`} breadcrumb={`${board.name} · ${sprint.status}`} testID="close-sprint-screen">
      <StatusNote>{`${counts.finished} finished tasks stay in ${sprint.name}. ${counts.unfinished} unfinished tasks return to the backlog.`}</StatusNote>
      <Text style={styles.bodyText}>Unfinished work keeps its status, dates and assignees. Cancelled items also return to the backlog.</Text>
      <Text style={styles.warningText}>Closing saves the result and cannot be undone.</Text>
      {project.isArchived ? <StatusNote>Archived project · This sprint cannot be changed.</StatusNote> : null}
      {sprint.status !== 'ACTIVE' ? <StatusNote>A planned sprint must be started before it can be closed.</StatusNote> : null}
      {project.role !== 'OWNER' && !project.isArchived ? <StatusNote>Only the project Owner can close a sprint.</StatusNote> : null}
      {error ? <ErrorBanner>{error}</ErrorBanner> : null}
      {canClose ? <Button label={pending ? 'Closing...' : 'Close sprint'} size="lg" block loading={pending} onPress={() => void close()} testID="confirm-close-sprint" /> : null}
      <Button label={sprint.status === 'ACTIVE' ? 'Keep sprint active' : 'Back to sprint'} variant="outline" size="lg" block disabled={pending} onPress={() => router.canGoBack() ? router.back() : router.replace({ pathname: '/sprints/[boardId]', params: { boardId } })} testID="cancel-close-sprint" />
    </TaskScreen>
  );
}

export function DeleteSprintScreen() {
  const { boardId, sprintId } = useSprintRouteParams();
  const router = useRouter();
  const { state, retry } = useBoardSprints(boardId);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (state.status === 'loading') return <TaskScreen title="Delete sprint"><Text style={styles.meta}>Loading sprint...</Text><Skeleton width="100%" height={80} /></TaskScreen>;
  if (state.status === 'error') return <TaskScreen title="Delete sprint"><LoadProblem message={state.message} onRetry={retry} /><BackButton boardId={boardId} /></TaskScreen>;
  const { board, project } = state.workspace;
  const sprint = sprintFor(state.workspace, sprintId);
  if (!sprint) return <TaskScreen title="Sprint unavailable"><StatusNote>This sprint may have been deleted.</StatusNote><BackButton boardId={boardId} /></TaskScreen>;
  const canDelete = project.role === 'OWNER' && !project.isArchived && sprint.status !== 'CLOSED';
  const deleteSprint = async () => {
    if (!canDelete || pending) return;
    setPending(true); setError(null);
    try {
      const deleted = await deleteSprintRequest(sprint.id);
      router.replace({ pathname: '/sprints/[boardId]', params: { boardId, deleted: sprint.name, returnedCount: String(deleted.tasksMovedToBacklog.length) } });
    } catch (failure) { setError(sprintErrorMessage(failure)); setPending(false); }
  };
  return (
    <TaskScreen title={`Delete ${sprint.name}?`} breadcrumb={`${board.name} · ${sprint.status}`} testID="delete-sprint-screen">
      <StatusNote>{`${plural(sprint.tasks.length, 'task')} return to the backlog, including done tasks. No tasks are deleted.`}</StatusNote>
      <Text style={styles.bodyText}>Their statuses, dates and assignees stay the same. Deleting the sprint cannot be undone.</Text>
      {project.isArchived ? <StatusNote>Archived project · This sprint cannot be changed.</StatusNote> : null}
      {!canDelete && !project.isArchived ? <StatusNote>Only the project Owner can delete a planned or active sprint.</StatusNote> : null}
      {error ? <ErrorBanner>{error}</ErrorBanner> : null}
      {canDelete ? <Button label={pending ? 'Deleting...' : 'Delete sprint'} size="lg" block loading={pending} onPress={() => void deleteSprint()} testID="confirm-delete-sprint" /> : null}
      <Button label="Keep sprint" variant="outline" size="lg" block disabled={pending} onPress={() => router.canGoBack() ? router.back() : router.replace({ pathname: '/sprints/[boardId]', params: { boardId } })} testID="cancel-delete-sprint" />
    </TaskScreen>
  );
}

const styles = StyleSheet.create({
  sprintCard: { padding: 12, gap: 8, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, backgroundColor: colors.card },
  cardTitle: { fontSize: 15, lineHeight: 22, fontWeight: '700', color: colors.foreground },
  meta: { fontSize: 12, lineHeight: 18, color: colors.mutedForeground },
  sectionTitle: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: colors.foreground, marginTop: 4 },
  bodyText: { fontSize: 14, lineHeight: 21, color: colors.foreground },
  warningText: { fontSize: 13, lineHeight: 19, color: colors.foreground, fontWeight: '600' },
  input: { fontSize: 16, color: colors.foreground, paddingVertical: 10 },
  taskRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: touchTarget, padding: 10, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.card },
  taskText: { flex: 1, gap: 2, minWidth: 0 },
  taskTitle: { fontSize: 14, lineHeight: 20, color: colors.foreground, fontWeight: '600' },
  checkbox: { minHeight: touchTarget, paddingHorizontal: 10, justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md },
  checkboxSelected: { backgroundColor: colors.muted, borderColor: colors.foreground },
  checkboxText: { fontSize: 12, color: colors.foreground },
  resultCard: { padding: 12, gap: 6, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, backgroundColor: colors.card },
  resultTask: { fontSize: 12, lineHeight: 18, color: colors.mutedForeground },
});
