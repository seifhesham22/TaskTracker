import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AccessDenied, AccessProblem } from '../../../components/access/AccessScreens';
import { AlertNote, BUTTON_HEIGHT, StatusNote } from '../../../components/projects/ProjectParts';
import { TaskScreen } from '../../../components/task/TaskScreen';
import { Button, Skeleton } from '../../../components/ui';
import { useBoardRepository } from '../../../data/BoardRepositoryContext';
import { sameId } from '../../../domain/access';
import {
  PROJECT_PROGRESS_LABELS,
  PROJECT_SUMMARY_EMPTY,
  PROJECT_SUMMARY_LOAD_FAILED,
  PROJECT_SUMMARY_LOADING,
  PROJECT_SUMMARY_REFRESH_FAILED,
  PROJECT_SUMMARY_SUBTITLE,
  projectSummaryErrorMessage,
  projectTaskCountLabel,
  statusPercentLabel,
} from '../../../domain/projectSummary';
import type { ColumnCategory } from '../../../domain/models';
import { useAccessCheckedLoad } from '../../../hooks/useAccessCheckedLoad';
import { useProjectProgressSummary } from '../../../hooks/useProjectProgressSummary';
import { colors, radius, touchTarget } from '../../../theme/tokens';

/** US-27: backend-saved counts for every board in the selected project, including subtasks. */
export default function ProjectProgressSummaryScreen() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const router = useRouter();
  const repository = useBoardRepository();
  const loadProject = useCallback(() => repository.getProject(projectId ?? '', true), [repository, projectId]);
  // Archived projects are not in the active-project list; foreground and focus checks still
  // confirm access, while this screen avoids treating an archived member project as revoked.
  const access = useAccessCheckedLoad(projectId, loadProject, { poll: false });
  const summary = useProjectProgressSummary(projectId);

  const project =
    access.state.status === 'ready' && sameId(access.state.data.id, projectId) ? access.state.data : null;
  const backToProject = () => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/projects/[projectId]', params: { projectId: projectId ?? '' } });
  };
  const retryAll = () => {
    if (access.state.status !== 'ready') access.retry();
    summary.retry();
  };
  const refreshAll = () => {
    access.refresh();
    summary.refresh();
  };

  if (access.state.status === 'denied') return <AccessDenied denial={access.state.denial} />;
  if (summary.state.status === 'denied') return <AccessDenied denial={summary.state.revoked ? 'revoked' : 'unavailable'} />;

  if (summary.state.status === 'error' && access.state.status === 'unverified') {
    return <AccessProblem error={access.state.error} onRetry={retryAll} />;
  }

  const subtitle = (
    <Text style={styles.subtitle} testID="project-summary-subtitle">
      {PROJECT_SUMMARY_SUBTITLE(project?.name ?? '')}
    </Text>
  );

  if (summary.state.status === 'error') {
    return (
      <TaskScreen title="Project summary" testID="project-summary-screen">
        {subtitle}
        <AlertNote testID="project-summary-error">
          {projectSummaryErrorMessage(summary.state.error) || PROJECT_SUMMARY_LOAD_FAILED}
        </AlertNote>
        <Button label="Try again" size="lg" block style={styles.button} onPress={retryAll} testID="project-summary-retry" />
        <Button label="Back to project" variant="outline" size="lg" block style={styles.button} onPress={backToProject} />
      </TaskScreen>
    );
  }

  if (summary.state.status !== 'ready') {
    return (
      <TaskScreen title="Project summary" testID="project-summary-screen">
        {subtitle}
        <SummarySkeleton />
      </TaskScreen>
    );
  }

  const { data, refreshing, stale, notice } = summary.state;
  const openStatus = (status: ColumnCategory) =>
    router.push({
      pathname: '/projects/[projectId]/backlog',
      params: {
        projectId: data.projectId,
        projectName: project?.name ?? '',
        status,
        fromSummary: 'true',
      },
    });

  return (
    <TaskScreen
      title="Project summary"
      refreshing={refreshing || (access.state.status === 'ready' && access.state.refreshing)}
      onRefresh={refreshAll}
      testID="project-summary-screen"
    >
      {subtitle}
      {project?.isArchived ? (
        <StatusNote testID="project-summary-archived">
          Archived project · Read only. The Owner can restore it to allow changes.
        </StatusNote>
      ) : null}
      {notice ? <StatusNote announce testID="project-summary-updated">{notice}</StatusNote> : null}
      {stale ? <AlertNote testID="project-summary-stale">{PROJECT_SUMMARY_REFRESH_FAILED}</AlertNote> : null}

      <View style={styles.totals}>
        <Text style={styles.totalCount} accessibilityLabel={`${data.totalCount} total tasks`} testID="project-summary-total">
          {projectTaskCountLabel(data.totalCount)}
        </Text>
        <Text style={styles.subtaskCount} testID="project-summary-subtasks">
          {`Including ${data.subtaskCount} ${data.subtaskCount === 1 ? 'subtask' : 'subtasks'} · Each item counted once`}
        </Text>
      </View>

      <View style={styles.statusList} testID="project-summary-statuses">
        {data.statuses.map(({ status, count, percent }) => (
          <Pressable
            key={status}
            accessibilityRole="button"
            accessibilityLabel={`${PROJECT_PROGRESS_LABELS[status]}, ${count} ${count === 1 ? 'task' : 'tasks'}, ${statusPercentLabel(percent)}`}
            onPress={() => openStatus(status)}
            style={styles.statusRow}
            testID={`project-summary-status-${status}`}
          >
            <View style={styles.statusHeading}>
              <Text style={styles.statusName}>{PROJECT_PROGRESS_LABELS[status]}</Text>
              <Text style={styles.statusCount}>{`${count}  /  ${statusPercentLabel(percent)}`}</Text>
            </View>
            <View style={styles.track} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <View
                style={[
                  styles.bar,
                  {
                    width: data.totalCount === 0 ? '0%' : `${Math.min((count / data.totalCount) * 100, 100)}%`,
                    backgroundColor: colors.status[status],
                  },
                ]}
              />
            </View>
          </Pressable>
        ))}
      </View>

      {data.totalCount === 0 ? <StatusNote testID="project-summary-empty">{PROJECT_SUMMARY_EMPTY}</StatusNote> : null}

      <Button
        label={stale ? 'Try again' : 'Refresh summary'}
        variant="outline"
        size="lg"
        block
        loading={refreshing}
        style={styles.button}
        onPress={refreshAll}
        testID="project-summary-refresh"
      />
      <Button label="Back to project" variant="outline" size="lg" block style={styles.button} onPress={backToProject} />
    </TaskScreen>
  );
}

function SummarySkeleton() {
  return (
    <View style={styles.skeleton} testID="project-summary-loading" accessibilityRole="progressbar" accessibilityLabel={PROJECT_SUMMARY_LOADING}>
      <StatusNote announce>{PROJECT_SUMMARY_LOADING}</StatusNote>
      <Skeleton width="46%" height={32} />
      <Skeleton width="68%" height={18} />
      {[0, 1, 2, 3, 4].map((row) => (
        <Skeleton key={row} width="100%" height={28} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  subtitle: { fontSize: 14, lineHeight: 20, color: colors.mutedForeground, marginTop: -8 },
  totals: { gap: 4 },
  totalCount: { fontSize: 32, lineHeight: 38, fontWeight: '700', color: colors.foreground },
  subtaskCount: { fontSize: 14, lineHeight: 20, color: colors.mutedForeground },
  statusList: { gap: 4 },
  statusRow: { minHeight: touchTarget, justifyContent: 'center', gap: 4 },
  statusHeading: { minHeight: 20, flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusName: { flex: 1, fontSize: 14, lineHeight: 20, color: colors.foreground },
  statusCount: { fontSize: 14, lineHeight: 20, color: colors.foreground, fontVariant: ['tabular-nums'] },
  track: { height: 4, width: '100%', overflow: 'hidden', borderRadius: radius.full, backgroundColor: colors.muted },
  bar: { height: '100%', minWidth: 0, borderRadius: radius.full },
  button: { height: BUTTON_HEIGHT },
  skeleton: { gap: 12 },
});
