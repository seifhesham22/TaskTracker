import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../auth/AuthContext';
import { ErrorText } from '../components/auth/AuthForm';
import {
  AlertNote,
  BUTTON_HEIGHT,
  CardButton,
  ItemCard,
  ProjectCardSkeletons,
  StatusNote,
} from '../components/projects/ProjectParts';
import { SuccessBanner, TaskScreen } from '../components/task/TaskScreen';
import { Button } from '../components/ui';
import { useBoardRepository } from '../data/BoardRepositoryContext';
import { onAccessLost, reportAccessConfirmed, reportAccessLost } from '../data/projectAccess';
import { accessProblemOf, sameId } from '../domain/access';
import { LOGOUT_FAILED } from '../domain/authErrors';
import { PROJECT_CREATED, projectAccessLabel } from '../domain/createProject';
import type { ProjectSummary } from '../domain/models';
import {
  LOADING_PROJECTS,
  NO_PROJECTS,
  PROJECTS_REFRESH_FAILED,
  PROJECTS_SUBTITLE,
  projectsLoadMessage,
} from '../domain/projectList';
import { useForegroundRefresh } from '../hooks/useForegroundRefresh';
import { colors } from '../theme/tokens';

type ProjectsState =
  /** Nothing confirmed yet: no project is shown, not even one from before. */
  | { status: 'loading' }
  | { status: 'ready'; projects: ProjectSummary[] }
  | { status: 'error'; message: string };

type LogoutState = 'idle' | 'loggingOut' | 'failed';

/**
 * US-6: the signed-in landing screen, the user's projects as the backend's `projects` lists them
 * (only the projects they are a member of, by name), each opening its workspace. Read again when
 * the screen comes into view, when the app comes back to the foreground, on pull-to-refresh and
 * with Refresh projects, so a project the user was removed from leaves the list.
 */
export default function ProjectsScreen() {
  const router = useRouter();
  const { logout } = useAuth();
  const repository = useBoardRepository();
  const [state, setState] = useState<ProjectsState>({ status: 'loading' });
  const [refreshFailed, setRefreshFailed] = useState(false);
  /** A read the user asked for (pull or Refresh projects) is under way. */
  const [refreshing, setRefreshing] = useState(false);
  const latest = useRef(0);
  /** The projects in the list on screen, to notice one that is gone. */
  const shownIds = useRef<string[]>([]);
  /** Set when a project is being opened, so a second tap doesn't open it twice. */
  const opening = useRef(false);

  // A project lost on any screen leaves the list at once, before the next read confirms it.
  useEffect(
    () =>
      onAccessLost((lostId) => {
        shownIds.current = shownIds.current.filter((id) => !sameId(id, lostId));
        setState((current) =>
          current.status === 'ready'
            ? { ...current, projects: current.projects.filter((p) => !sameId(p.id, lostId)) }
            : current,
        );
      }),
    [],
  );
  // Set by the Create a project screen once the backend has saved the project.
  const { created, lifecycle, projectName: lifecycleProjectName } = useLocalSearchParams<{
    created?: string;
    lifecycle?: string;
    projectName?: string;
  }>();
  const [logoutState, setLogoutState] = useState<LogoutState>('idle');

  const load = useCallback(() => {
    const request = ++latest.current;
    repository.listProjects().then(
      (projects) => {
        if (request !== latest.current) return;
        // A missing active project may have been archived. Confirm against the separate archived
        // query before clearing project screens as lost access.
        const listed = new Set(projects.map((p) => p.id.toLowerCase()));
        const missing = shownIds.current.filter((id) => !listed.has(id.toLowerCase()));
        const finishLoad = (archivedIds: Set<string>, archiveCheckFailed = false) => {
          if (request !== latest.current) return;
          missing.forEach((id) => {
            if (!archivedIds.has(id.toLowerCase())) reportAccessLost(id);
          });
          projects.forEach((p) => reportAccessConfirmed(p.id));
          shownIds.current = [...projects.map((p) => p.id), ...(archiveCheckFailed ? missing : [])];
          setRefreshFailed(false);
          setRefreshing(false);
          // An empty list is an answer, not a failure: the user is in no active project.
          setState({ status: 'ready', projects });
        };
        if (missing.length > 0) {
          repository.listArchivedProjects().then(
            (archived) => finishLoad(new Set(archived.map((p) => p.id.toLowerCase()))),
            // If the archived query failed, don't clear project screens on an unconfirmed absence.
            () => finishLoad(new Set(missing.map((id) => id.toLowerCase())), true),
          );
          return;
        }
        projects.forEach((p) => reportAccessConfirmed(p.id));
        shownIds.current = projects.map((p) => p.id);
        setRefreshFailed(false);
        setRefreshing(false);
        // An empty list is an answer, not a failure: the user is in no project.
        setState({ status: 'ready', projects });
      },
      (error: unknown) => {
        if (request !== latest.current) return;
        setRefreshing(false);
        // An expired session is signing the user out: nothing to say here.
        if (accessProblemOf(error) === 'expired') return;
        // A failed refresh keeps the projects already confirmed; a lost one still leaves (above).
        setRefreshFailed(true);
        setState((current) =>
          current.status === 'ready' ? current : { status: 'error', message: projectsLoadMessage(error) },
        );
      },
    );
  }, [repository]);

  // Read from the backend each time the list comes into view: back from a workspace, a project
  // the user lost meanwhile is gone, and a newly created one shows at once.
  useFocusEffect(
    useCallback(() => {
      opening.current = false;
      load();
      return () => {
        latest.current += 1;
        setRefreshing(false);
      };
    }, [load]),
  );

  // Back from the background: a project the user was removed from in the meantime drops off.
  useForegroundRefresh(load);

  const refresh = useCallback(() => {
    setRefreshing(true);
    load();
  }, [load]);

  const retry = () => {
    setState({ status: 'loading' });
    load();
  };

  /** Leaves the list; the note about a created project has been seen by then. */
  const leaveTo = (href: Parameters<typeof router.push>[0]) => {
    if (created) router.setParams({ created: undefined });
    router.push(href);
  };

  const openProject = (projectId: string) => {
    if (opening.current) return;
    opening.current = true;
    leaveTo({ pathname: '/projects/[projectId]', params: { projectId } });
  };

  const onLogout = async () => {
    if (logoutState === 'loggingOut') return;
    setLogoutState('loggingOut');
    try {
      // On success the root layout's guard replaces this screen, so there is nothing to reset.
      await logout();
    } catch {
      setLogoutState('failed');
    }
  };

  const loggingOut = logoutState === 'loggingOut';
  const projects = state.status === 'ready' ? state.projects : [];

  return (
    <TaskScreen
      title="Your projects"
      refreshing={refreshing}
      onRefresh={state.status === 'loading' ? undefined : refresh}
      testID="projects-screen"
    >
      <Text style={styles.subtitle}>{PROJECTS_SUBTITLE}</Text>
      <Button
        label="Notifications"
        variant="outline"
        size="lg"
        block
        style={styles.button}
        onPress={() => leaveTo('/notifications')}
        testID="notifications-inbox"
      />

      {created ? <SuccessBanner>{PROJECT_CREATED}</SuccessBanner> : null}
      {lifecycle === 'archived' ? (
        <SuccessBanner>{`${lifecycleProjectName || 'Project'} archived. Find it in Archived projects.`}</SuccessBanner>
      ) : lifecycle === 'restored' ? (
        <SuccessBanner>{`${lifecycleProjectName || 'Project'} restored to active projects.`}</SuccessBanner>
      ) : null}

      {state.status === 'loading' ? (
        <>
          <StatusNote announce role="progressbar" testID="projects-loading">
            {LOADING_PROJECTS}
          </StatusNote>
          <ProjectCardSkeletons />
        </>
      ) : null}

      {state.status === 'error' ? (
        <>
          <AlertNote testID="projects-load-error">{state.message}</AlertNote>
          <Button label="Try again" size="lg" block style={styles.button} onPress={retry} testID="projects-retry" />
        </>
      ) : null}

      {state.status === 'ready' && projects.length === 0 ? (
        <>
          <StatusNote announce testID="projects-empty">
            {NO_PROJECTS}
          </StatusNote>
          <Button
            label="Create project"
            size="lg"
            block
            style={styles.button}
            onPress={() => leaveTo('/projects/new')}
            testID="create-project-button"
          />
          <Button
            label="View archived projects"
            variant="outline"
            size="lg"
            block
            style={styles.button}
            onPress={() => leaveTo('/projects/archived')}
            testID="view-archived-projects"
          />
        </>
      ) : null}

      {state.status === 'ready' && projects.length > 0 ? (
        <>
          {refreshFailed ? <AlertNote testID="projects-refresh-error">{PROJECTS_REFRESH_FAILED}</AlertNote> : null}
          <View style={styles.list} testID="projects-list">
            {projects.map((project) => (
              <ItemCard
                key={project.id}
                title={project.name}
                detail={projectAccessLabel(project.role)}
                extra={project.description}
                testID={`project-${project.id}`}
                action={
                  <CardButton
                    label={project.role === 'OWNER' ? 'Project settings' : 'Open project'}
                    accessibilityLabel={`Open ${project.name}`}
                    onPress={() => openProject(project.id)}
                    testID={`open-${project.id}`}
                  />
                }
              />
            ))}
          </View>
          <Button
            label={refreshFailed ? 'Try again' : 'Refresh projects'}
            variant="outline"
            size="lg"
            block
            loading={refreshing}
            style={styles.button}
            onPress={refresh}
            testID="projects-refresh"
          />
          <Button
            label="View archived projects"
            variant="outline"
            size="lg"
            block
            style={styles.button}
            onPress={() => leaveTo('/projects/archived')}
            testID="view-archived-projects"
          />
          {refreshFailed ? null : (
            <Button
              label="Create project"
              variant="outline"
              size="lg"
              block
              style={styles.button}
              onPress={() => leaveTo('/projects/new')}
              testID="create-project-button"
            />
          )}
        </>
      ) : null}

      <View style={styles.logout}>
        <Button
          label={loggingOut ? 'Logging out…' : 'Log out'}
          variant="ghost"
          size="lg"
          block
          loading={loggingOut}
          style={styles.button}
          onPress={() => void onLogout()}
          testID="logout-button"
        />
        {loggingOut ? <Text style={styles.hint}>Ending your session…</Text> : null}
        {logoutState === 'failed' ? (
          <>
            <ErrorText testID="logout-error">{LOGOUT_FAILED}</ErrorText>
            <Button label="Try again" size="lg" block style={styles.button} onPress={() => void onLogout()} testID="logout-retry" />
          </>
        ) : null}
      </View>
    </TaskScreen>
  );
}

const styles = StyleSheet.create({
  subtitle: { fontSize: 14, lineHeight: 20, color: colors.mutedForeground, marginTop: -8 },
  hint: { fontSize: 14, lineHeight: 20, color: colors.mutedForeground },
  list: { gap: 12 },
  button: { height: BUTTON_HEIGHT },
  logout: { marginTop: 'auto', paddingTop: 16, gap: 12 },
});
