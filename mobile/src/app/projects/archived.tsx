import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AlertNote, BUTTON_HEIGHT, CardButton, ItemCard, ProjectCardSkeletons, StatusNote } from '../../components/projects/ProjectParts';
import { TaskScreen } from '../../components/task/TaskScreen';
import { Button } from '../../components/ui';
import { useBoardRepository } from '../../data/BoardRepositoryContext';
import type { ProjectSummary } from '../../domain/models';
import { ROLE_LABELS } from '../../domain/members';
import { projectsLoadMessage } from '../../domain/projectList';
import { useForegroundRefresh } from '../../hooks/useForegroundRefresh';
import { colors } from '../../theme/tokens';

type State = { status: 'loading' } | { status: 'ready'; projects: ProjectSummary[] } | { status: 'error'; message: string };

function archivedDate(value?: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return `Archived ${new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' }).format(date)}`;
}

export default function ArchivedProjectsScreen() {
  const repository = useBoardRepository();
  const router = useRouter();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const latest = useRef(0);

  const load = useCallback(() => {
    const request = ++latest.current;
    repository.listArchivedProjects().then(
      (projects) => {
        if (request !== latest.current) return;
        setRefreshing(false);
        setState({ status: 'ready', projects });
      },
      (error: unknown) => {
        if (request !== latest.current) return;
        setRefreshing(false);
        setState({ status: 'error', message: projectsLoadMessage(error).replace('your projects', 'archived projects') });
      },
    );
  }, [repository]);

  useFocusEffect(
    useCallback(() => {
      load();
      return () => {
        latest.current += 1;
        setRefreshing(false);
      };
    }, [load]),
  );
  useForegroundRefresh(load);

  const refresh = () => {
    setRefreshing(true);
    load();
  };
  const retry = () => {
    setState({ status: 'loading' });
    load();
  };
  const openProject = (projectId: string) =>
    router.push({ pathname: '/projects/[projectId]', params: { projectId, fromArchived: 'true' } });
  const projects = state.status === 'ready' ? state.projects : [];

  return (
    <TaskScreen
      title="Your projects"
      refreshing={refreshing}
      onRefresh={state.status === 'loading' ? undefined : refresh}
      testID="archived-projects-screen"
    >
      <Text style={styles.subtitle}>Archived projects</Text>
      {state.status === 'loading' ? (
        <>
          <StatusNote announce role="progressbar" testID="archived-projects-loading">Loading archived projects…</StatusNote>
          <ProjectCardSkeletons />
        </>
      ) : null}
      {state.status === 'error' ? (
        <>
          <AlertNote testID="archived-projects-error">{state.message}</AlertNote>
          <Button label="Try again" size="lg" block style={styles.button} onPress={retry} testID="archived-projects-retry" />
        </>
      ) : null}
      {state.status === 'ready' && projects.length === 0 ? (
        <StatusNote announce testID="archived-projects-empty">
          No archived projects. Projects you archive will appear here.
        </StatusNote>
      ) : null}
      {state.status === 'ready' && projects.length > 0 ? (
        <View style={styles.list} testID="archived-projects-list">
          {projects.map((project) => {
            const details = [project.key, archivedDate(project.archivedAt), ROLE_LABELS[project.role ?? ''] ?? project.role]
              .filter(Boolean)
              .join(' · ');
            return (
              <ItemCard
                key={project.id}
                title={project.name}
                detail={details ? `${details} · Archived · Read only` : 'Archived · Read only'}
                testID={`archived-project-${project.id}`}
                action={
                  <CardButton
                    label="Open project"
                    accessibilityLabel={`Open archived project ${project.name}`}
                    onPress={() => openProject(project.id)}
                    testID={`open-archived-${project.id}`}
                  />
                }
              />
            );
          })}
        </View>
      ) : null}
      {state.status === 'ready' ? (
        <Button
          label="View active projects"
          variant="outline"
          size="lg"
          block
          loading={refreshing}
          style={styles.button}
          onPress={() => router.replace('/')}
          testID="view-active-projects"
        />
      ) : null}
    </TaskScreen>
  );
}

const styles = StyleSheet.create({
  subtitle: { fontSize: 14, lineHeight: 20, color: colors.mutedForeground, marginTop: -8 },
  list: { gap: 12 },
  button: { height: BUTTON_HEIGHT },
});
