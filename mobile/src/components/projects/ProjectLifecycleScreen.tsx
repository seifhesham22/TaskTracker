import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, StyleSheet, Text } from 'react-native';

import { AccessDenied, AccessProblem, CheckingAccess } from '../access/AccessScreens';
import { AlertNote, BUTTON_HEIGHT, StatusNote } from './ProjectParts';
import { TaskScreen } from '../task/TaskScreen';
import { Button } from '../ui';
import { useBoardRepository } from '../../data/BoardRepositoryContext';
import { reportAccessLost } from '../../data/projectAccess';
import { GraphQLResponseError, hasErrorCode } from '../../api/graphql';
import { useAccessCheckedLoad } from '../../hooks/useAccessCheckedLoad';
import { colors } from '../../theme/tokens';

type LifecycleKind = 'archive' | 'restore';

const permissionMessage = 'Only the project Owner can change this project’s archive status.';
const unavailableMessage = 'This project is no longer available. Return to your projects.';
const unknownMessage = 'Couldn’t confirm the project change. Check the current project state before retrying.';

function failureMessage(error: unknown, kind: LifecycleKind) {
  if (hasErrorCode(error, 'AUTH_NOT_AUTHORIZED')) return permissionMessage;
  if (hasErrorCode(error, 'PROJECT_ARCHIVED')) return 'This project is archived and read-only. Refresh its current state before trying again.';
  if (hasErrorCode(error, 'NOT_FOUND')) return unavailableMessage;
  if (error instanceof GraphQLResponseError) return unknownMessage;
  return kind === 'archive'
    ? 'Couldn’t archive the project. Its saved data is unchanged. Try again.'
    : 'Couldn’t restore the project. Its saved data is unchanged. Try again.';
}

export function ProjectLifecycleScreen({ kind }: { kind: LifecycleKind }) {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const router = useRouter();
  const repository = useBoardRepository();
  const load = useCallback(() => repository.getProject(projectId ?? '', true), [repository, projectId]);
  const access = useAccessCheckedLoad(projectId, load);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!working) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, [working]);

  const back = () => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/projects/[projectId]', params: { projectId } });
  };

  if (access.state.status === 'checking') return <CheckingAccess />;
  if (access.state.status === 'denied') return <AccessDenied denial={access.state.denial} />;
  if (access.state.status === 'unverified') return <AccessProblem error={access.state.error} onRetry={access.retry} />;

  const project = access.state.data;
  const isArchive = kind === 'archive';
  const stateMatches = isArchive ? !project.isArchived : project.isArchived;
  const owner = project.role === 'OWNER';

  const submit = async () => {
    if (inFlight.current || !stateMatches || !owner) return;
    inFlight.current = true;
    setWorking(true);
    setError(null);
    try {
      const result = isArchive ? await repository.archiveProject(project.id) : await repository.restoreProject(project.id);
      const confirmed = isArchive
        ? result.id === project.id && result.isArchived && typeof result.archivedAt === 'string' && result.archivedAt.length > 0
        : result.id === project.id && !result.isArchived && result.archivedAt === null;
      if (!confirmed) throw new Error('The server did not confirm the requested project state.');

      // The mutation response is authoritative. Refresh both distinct lists in the background,
      // then let the destination list read them again on focus.
      await Promise.allSettled([repository.listProjects(), repository.listArchivedProjects()]);
      if (mounted.current) {
        router.dismissTo({
          pathname: '/',
          params: { lifecycle: isArchive ? 'archived' : 'restored', projectName: result.name },
        });
      }
    } catch (failure) {
      if (!mounted.current) return;
      if (hasErrorCode(failure, 'NOT_FOUND')) {
        if (projectId) reportAccessLost(projectId);
        router.replace('/');
        return;
      }
      setError(failureMessage(failure, kind));
      // Conflicts and permission changes can make the confirmation stale. Re-read before retry.
      if (hasErrorCode(failure, 'PROJECT_ARCHIVED') || hasErrorCode(failure, 'AUTH_NOT_AUTHORIZED')) {
        access.reload();
        await Promise.allSettled([repository.listProjects(), repository.listArchivedProjects()]);
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) setWorking(false);
    }
  };

  return (
    <TaskScreen title={`${isArchive ? 'Archive' : 'Restore'} ${project.name}?`} testID={`${kind}-project-screen`}>
      <Stack.Screen options={{ gestureEnabled: !working }} />
      <Text style={styles.subtitle}>{project.role === 'OWNER' ? 'Owner' : project.role ?? 'Project member'} · Project settings</Text>
      <Text style={styles.body}>
        {isArchive
          ? 'The project leaves active lists. Members can still read its boards, tasks, sprints, comments, and history, but cannot edit them.'
          : 'Return this project to active lists. Current members keep their roles and can work again as their permissions allow.'}
      </Text>
      <StatusNote testID="lifecycle-preserved-note">
        {isArchive
          ? 'No data is deleted. Boards, tasks, sprint state, comments, dependencies, members, and roles are preserved. Task history keeps its normal 90-day limit.'
          : 'Saved boards, tasks, sprint state, comments, dependencies, and memberships stay as they are.'}
      </StatusNote>
      {error ? <AlertNote testID="lifecycle-error">{error}</AlertNote> : null}
      {!owner ? (
        <StatusNote testID="lifecycle-owner-only">{`Only the project Owner can ${isArchive ? 'archive' : 'restore'} this project.`}</StatusNote>
      ) : !stateMatches ? (
        <StatusNote testID="lifecycle-state-changed">
          {`${isArchive ? 'This project is already archived.' : 'This project is already active.'} Return to the project list to continue.`}
        </StatusNote>
      ) : null}
      {owner && stateMatches ? (
        <Button
          label={working ? `${isArchive ? 'Archiving' : 'Restoring'}…` : `${isArchive ? 'Archive' : 'Restore'} project`}
          size="lg"
          block
          loading={working}
          style={styles.button}
          onPress={() => void submit()}
          testID={`${kind}-project-confirm`}
        />
      ) : null}
      <Button
        label={isArchive ? 'Keep project active' : 'Keep archived'}
        variant="outline"
        size="lg"
        block
        disabled={working}
        style={styles.button}
        onPress={back}
        testID="cancel-lifecycle"
      />
    </TaskScreen>
  );
}

const styles = StyleSheet.create({
  subtitle: { fontSize: 14, lineHeight: 20, color: colors.mutedForeground, marginTop: -8 },
  body: { fontSize: 15, lineHeight: 22, color: colors.foreground },
  button: { height: BUTTON_HEIGHT },
});
