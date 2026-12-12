import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { BackHandler, Text } from 'react-native';

import { AccessDenied } from '../../../components/access/AccessScreens';
import { AlertNote, StatusNote } from '../../../components/projects/ProjectParts';
import { TimelineChart } from '../../../components/timeline/TimelineChart';
import {
  RangeButtons,
  ScalePicker,
  TaskPreview,
  TimelineLoading,
  UndatedTasks,
  timelineStyles as styles,
} from '../../../components/timeline/TimelineParts';
import { SuccessBanner, TaskScreen } from '../../../components/task/TaskScreen';
import { Button } from '../../../components/ui';
import { useBoardRepository } from '../../../data/BoardRepositoryContext';
import type { ProjectDetails } from '../../../domain/models';
import {
  NO_SCHEDULED_TASKS,
  PARTIAL_LEGEND,
  TIMELINE_LEGEND,
  TIMELINE_REFRESH_FAILED,
  TIMELINE_TITLE,
  dateKind,
  swipeHint,
  taskById,
  timelineErrorMessage,
  timelineRows,
  undatedLinks,
  undatedLinksNote,
  viewUndatedLabel,
  type ProjectTimeline,
  type TimelineTask,
} from '../../../domain/timeline';
import { useAccessCheckedLoad } from '../../../hooks/useAccessCheckedLoad';
import { useProjectTimeline } from '../../../hooks/useProjectTimeline';
import { useTimelineViewport } from '../../../hooks/useTimelineViewport';

/**
 * US-21: the project's timeline (Gantt chart), for every member. The project is read with the
 * same membership check as every project screen; the tasks, their saved dates and their links come
 * from the backend's `schedule` query and are drawn exactly as saved.
 */
export default function ProjectTimelineScreen() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const router = useRouter();
  const repository = useBoardRepository();
  const loadProject = useCallback(() => repository.getProject(projectId ?? '', true), [repository, projectId]);
  const access = useAccessCheckedLoad(projectId, loadProject);
  const schedule = useProjectTimeline(projectId);

  const backToProject = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/projects/[projectId]', params: { projectId: projectId ?? '' } });
  }, [router, projectId]);

  const project = access.state.status === 'ready' ? access.state.data : null;
  const name = project?.name ?? '';

  if (access.state.status === 'denied') return <AccessDenied denial={access.state.denial} />;
  if (schedule.state.status === 'denied') return <AccessDenied denial={schedule.state.revoked ? 'revoked' : 'unavailable'} />;

  const retryAll = () => {
    if (access.state.status !== 'ready') access.retry();
    schedule.retry();
  };

  // Nothing could be read: the error and Try again, never an empty chart.
  const failure =
    schedule.state.status === 'error'
      ? schedule.state.message
      : access.state.status === 'unverified' && schedule.state.status !== 'ready'
        ? timelineErrorMessage(access.state.error)
        : null;
  if (failure) {
    return (
      <TaskScreen title={TIMELINE_TITLE} testID="timeline-screen">
        {name ? <Text style={styles.subtitle}>{name}</Text> : null}
        {project?.isArchived ? <StatusNote testID="archived-timeline-note">Archived project · Read only. Saved dates and dependencies remain available to read.</StatusNote> : null}
        <AlertNote testID="timeline-error">{failure}</AlertNote>
        <Button label="Try again" size="lg" block style={styles.button} onPress={retryAll} testID="timeline-retry" />
        <Button label="Back to project" variant="outline" size="lg" block style={styles.button} onPress={backToProject} testID="back-to-project" />
      </TaskScreen>
    );
  }

  if (!project || schedule.state.status !== 'ready') {
    return (
      <TaskScreen title={TIMELINE_TITLE} testID="timeline-screen">
        {name ? <Text style={styles.subtitle}>{name}</Text> : null}
        {project?.isArchived ? <StatusNote testID="archived-timeline-note">Archived project · Read only. Saved dates and dependencies remain available to read.</StatusNote> : null}
        <TimelineLoading />
      </TaskScreen>
    );
  }

  const { data, refreshing, stale, notice } = schedule.state;
  return (
    <TimelineBody
      // A different project starts from its own view, never another project's.
      key={projectId}
      project={project}
      timeline={data}
      refreshing={refreshing}
      stale={stale}
      notice={notice}
      onRefresh={() => {
        access.refresh();
        schedule.refresh();
      }}
      onBackToProject={backToProject}
      onDismissNotice={schedule.dismissNotice}
    />
  );
}

type Mode = { kind: 'chart' } | { kind: 'undated' } | { kind: 'task'; taskId: string };

function TimelineBody({
  project,
  timeline,
  refreshing,
  stale,
  notice,
  onRefresh,
  onBackToProject,
  onDismissNotice,
}: {
  project: ProjectDetails;
  timeline: ProjectTimeline;
  refreshing: boolean;
  stale: boolean;
  notice: string | null;
  onRefresh: () => void;
  onBackToProject: () => void;
  /** The “refreshed” note belongs to the view it appeared on. */
  onDismissNotice: () => void;
}) {
  const router = useRouter();
  const { dated, undated } = useMemo(() => timelineRows(timeline), [timeline]);
  const viewport = useTimelineViewport(dated);
  const [mode, setModeState] = useState<Mode>({ kind: 'chart' });
  const setMode = (next: Mode) => {
    onDismissNotice();
    setModeState(next);
  };
  const previewed = mode.kind === 'task' ? taskById(timeline, mode.taskId) : null;
  // A task that is gone after a refresh can't be shown: back to the chart.
  const current: Mode = mode.kind === 'task' && !previewed ? { kind: 'chart' } : mode;

  // Android's back button leaves a task or the undated list for the chart, as Back to timeline does.
  useFocusEffect(
    useCallback(() => {
      if (current.kind === 'chart') return undefined;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        onDismissNotice();
        setModeState({ kind: 'chart' });
        return true;
      });
      return () => subscription.remove();
    }, [current.kind, onDismissNotice]),
  );

  const openTask = (task: TimelineTask) =>
    router.push({ pathname: '/tasks/[taskId]', params: { taskId: task.id, boardId: task.boardId } });
  const viewTasks = () =>
    router.push({ pathname: '/projects/[projectId]/backlog', params: { projectId: project.id, projectName: project.name } });
  const backToChart = () => setMode({ kind: 'chart' });

  const status = (
    <>
      {project.isArchived ? <StatusNote testID="archived-timeline-note">Archived project · Read only. Saved dates and dependencies remain available to read.</StatusNote> : null}
      {notice ? <SuccessBanner>{notice}</SuccessBanner> : null}
      {stale ? <AlertNote testID="timeline-stale">{TIMELINE_REFRESH_FAILED}</AlertNote> : null}
    </>
  );

  if (current.kind === 'task' && previewed) {
    return (
      <TaskScreen title={previewed.title} refreshing={refreshing} onRefresh={onRefresh} testID="timeline-screen">
        <TaskPreview
          timeline={timeline}
          task={previewed}
          projectName={project.name}
          status={status}
          onOpenTask={openTask}
          onOpenLinked={(taskId) => setMode({ kind: 'task', taskId })}
          onBack={backToChart}
        />
      </TaskScreen>
    );
  }

  const subtitle = (
    <Text style={styles.subtitle} testID="timeline-subtitle">
      {`${project.name} · ${viewport.label}`}
    </Text>
  );

  if (current.kind === 'undated') {
    return (
      <TaskScreen title={TIMELINE_TITLE} refreshing={refreshing} onRefresh={onRefresh} testID="timeline-screen">
        {subtitle}
        {status}
        <UndatedTasks timeline={timeline} tasks={undated} onOpenTask={openTask} onBack={backToChart} />
      </TaskScreen>
    );
  }

  const viewUndated =
    undated.length > 0 ? (
      <Button
        label={viewUndatedLabel(undated.length)}
        variant={dated.length ? 'outline' : 'default'}
        size="lg"
        block
        style={styles.button}
        onPress={() => setMode({ kind: 'undated' })}
        testID="timeline-view-undated"
      />
    ) : null;

  const partial = dated.some((t) => dateKind(t) !== 'both');
  const offChart = undatedLinks(timeline).length;

  return (
    <TaskScreen title={TIMELINE_TITLE} refreshing={refreshing} onRefresh={onRefresh} testID="timeline-screen">
      {subtitle}
      {status}
      {dated.length === 0 ? (
        <>
          <StatusNote announce testID="timeline-empty">
            {NO_SCHEDULED_TASKS}
          </StatusNote>
          {viewUndated}
          <Button
            label="View tasks"
            variant={undated.length ? 'outline' : 'default'}
            size="lg"
            block
            style={styles.button}
            onPress={viewTasks}
            testID="timeline-view-tasks"
          />
          <Button label="Back to project" variant="outline" size="lg" block style={styles.button} onPress={onBackToProject} testID="back-to-project" />
        </>
      ) : (
        <>
          <RangeButtons label={viewport.label} onPrevious={viewport.previous} onToday={viewport.goToday} onNext={viewport.next} />
          <TimelineChart
            timeline={timeline}
            rows={dated}
            viewport={viewport}
            onOpenTask={(taskId) => setMode({ kind: 'task', taskId })}
          />
          <Text style={styles.hint}>{TIMELINE_LEGEND}</Text>
          {partial ? <Text style={styles.hint}>{PARTIAL_LEGEND}</Text> : null}
          {offChart ? (
            <Text style={styles.hint} testID="timeline-undated-links">
              {undatedLinksNote(offChart)}
            </Text>
          ) : null}
          <ScalePicker scale={viewport.scale} onChange={viewport.setScale} />
          {viewUndated}
          <Text style={styles.hint}>{swipeHint(viewport.scale)}</Text>
        </>
      )}
    </TaskScreen>
  );
}
