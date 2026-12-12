import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { StyleSheet, Text } from 'react-native';

import { AccessDenied } from '../../../components/access/AccessScreens';
import {
  ForecastLoading,
  ForecastWarnings,
  HowCalculated,
  IncompleteEstimate,
  NoRemainingWork,
  PlannedFinish,
  type OpenTask,
} from '../../../components/forecast/ForecastParts';
import { AlertNote, BUTTON_HEIGHT, StatusNote } from '../../../components/projects/ProjectParts';
import { SuccessBanner, TaskScreen } from '../../../components/task/TaskScreen';
import { Button } from '../../../components/ui';
import { useBoardRepository } from '../../../data/BoardRepositoryContext';
import {
  FORECAST_REFRESH_FAILED,
  FORECAST_TITLE,
  REFRESH_FORECAST,
  forecastErrorMessage,
  forecastSubtitle,
  lastCalculatedLabel,
} from '../../../domain/forecast';
import { useAccessCheckedLoad } from '../../../hooks/useAccessCheckedLoad';
import { useProjectForecast } from '../../../hooks/useProjectForecast';
import { colors } from '../../../theme/tokens';

/**
 * US-28: the project's finish forecast, for every member. The project is read with the same
 * membership check as every project screen; the forecast is the backend's `projectSummary.forecast`,
 * shown exactly as calculated there: its status, its date only when calculated, the tasks it names
 * and its warnings. The app never calculates, moves or guesses a date.
 */
export default function ProjectForecastScreen() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const router = useRouter();
  const repository = useBoardRepository();
  const loadProject = useCallback(() => repository.getProject(projectId ?? '', true), [repository, projectId]);
  const access = useAccessCheckedLoad(projectId, loadProject);
  const forecast = useProjectForecast(projectId);

  const backToProject = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/projects/[projectId]', params: { projectId: projectId ?? '' } });
  }, [router, projectId]);

  const project = access.state.status === 'ready' ? access.state.data : null;
  const archivedNote = project?.isArchived ? (
    <StatusNote testID="archived-forecast-note">Archived project · Read only. Forecast data remains available to read.</StatusNote>
  ) : null;
  const subtitle = (
    <Text style={styles.subtitle} testID="forecast-subtitle">
      {forecastSubtitle(project?.name ?? '')}
    </Text>
  );

  if (access.state.status === 'denied') return <AccessDenied denial={access.state.denial} />;
  if (forecast.state.status === 'denied') return <AccessDenied denial={forecast.state.revoked ? 'revoked' : 'unavailable'} />;

  const retryAll = () => {
    if (access.state.status !== 'ready') access.retry();
    forecast.retry();
  };

  // Nothing could be calculated: the error and Try again, never a date, an incomplete or an empty result.
  const failure =
    forecast.state.status === 'error'
      ? forecast.state.message
      : access.state.status === 'unverified' && forecast.state.status !== 'ready'
        ? forecastErrorMessage(access.state.error)
        : null;
  if (failure) {
    return (
      <TaskScreen title={FORECAST_TITLE} testID="forecast-screen">
        {subtitle}
        {archivedNote}
        <AlertNote testID="forecast-error">{failure}</AlertNote>
        <Button label="Try again" size="lg" block style={styles.button} onPress={retryAll} testID="forecast-retry" />
        <Button label="Back to project" variant="outline" size="lg" block style={styles.button} onPress={backToProject} testID="back-to-project" />
      </TaskScreen>
    );
  }

  if (forecast.state.status !== 'ready' || access.state.status === 'checking') {
    return (
      <TaskScreen title={FORECAST_TITLE} testID="forecast-screen">
        {subtitle}
        {archivedNote}
        <ForecastLoading />
      </TaskScreen>
    );
  }

  const { data, calculatedAt, refreshing, stale, notice } = forecast.state;
  const lastCalculated = lastCalculatedLabel(calculatedAt);
  const refresh = () => {
    access.refresh();
    forecast.refresh();
  };
  const openTask: OpenTask = (task) =>
    router.push({ pathname: '/tasks/[taskId]', params: { taskId: task.id, boardId: task.boardId } });
  const viewTasks = () =>
    router.push({
      pathname: '/projects/[projectId]/backlog',
      params: { projectId: projectId ?? '', projectName: project?.name ?? '' },
    });

  return (
    <TaskScreen title={FORECAST_TITLE} refreshing={refreshing} onRefresh={refresh} testID="forecast-screen">
      {subtitle}
      {archivedNote}
      {notice ? <SuccessBanner>{notice}</SuccessBanner> : null}
      {stale ? <AlertNote testID="forecast-stale">{FORECAST_REFRESH_FAILED}</AlertNote> : null}
      {data.status === 'CALCULATED' ? (
        <PlannedFinish forecast={data} lastCalculated={lastCalculated} onOpenTask={openTask} />
      ) : data.status === 'INCOMPLETE' ? (
        <IncompleteEstimate forecast={data} lastCalculated={lastCalculated} onOpenTask={openTask} />
      ) : (
        <NoRemainingWork lastCalculated={lastCalculated} onViewTasks={viewTasks} />
      )}
      <ForecastWarnings forecast={data} onOpenTask={openTask} />
      <HowCalculated onViewTasks={viewTasks} />
      <Button
        label={stale ? 'Try again' : REFRESH_FORECAST}
        variant="outline"
        size="lg"
        block
        loading={refreshing}
        style={styles.button}
        onPress={refresh}
        testID="forecast-refresh"
      />
      <Button label="Back to project" variant="outline" size="lg" block style={styles.button} onPress={backToProject} testID="back-to-project" />
    </TaskScreen>
  );
}

const styles = StyleSheet.create({
  subtitle: { fontSize: 14, lineHeight: 20, color: colors.mutedForeground, marginTop: -8 },
  button: { height: BUTTON_HEIGHT },
});
