import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect } from 'react';
import { StyleSheet, Text } from 'react-native';

import { AccessDenied, AccessProblem, CheckingAccess, useBackToProjects } from '../../../components/access/AccessScreens';
import { BUTTON_HEIGHT, CardButton, ItemCard, StatusNote } from '../../../components/projects/ProjectParts';
import { TaskScreen } from '../../../components/task/TaskScreen';
import { Button } from '../../../components/ui';
import { useBoardRepository } from '../../../data/BoardRepositoryContext';
import { reportAccessLost } from '../../../data/projectAccess';
import { ONLY_OWNER_CREATES_BOARDS } from '../../../domain/createBoard';
import { ROLE_LABELS } from '../../../domain/members';
import { BACKLOG_DETAIL, PROJECT_OPENED } from '../../../domain/projectList';
import { useAccessCheckedLoad } from '../../../hooks/useAccessCheckedLoad';
import { colors } from '../../../theme/tokens';

/**
 * US-5/US-6: a project's workspace: its boards and backlog, shown only once the backend has
 * confirmed the user is a member. Opened from the project list with the project's id, or a direct
 * link; both are checked the same way, every time.
 */
export default function ProjectScreen() {
  const { projectId, fromArchived } = useLocalSearchParams<{ projectId: string; fromArchived?: string }>();
  const router = useRouter();
  const repository = useBoardRepository();
  const backToProjects = useBackToProjects();
  const back = () => {
    if (fromArchived === 'true') router.replace('/projects/archived');
    else backToProjects();
  };
  const load = useCallback(() => repository.getProject(projectId ?? '', true), [repository, projectId]);
  const { state, retry, refresh } = useAccessCheckedLoad(projectId, load);

  // Refused (removed, deleted, or never there): the project leaves the list and every open screen
  // of it now, not only after the list's next read.
  const denied = state.status === 'denied';
  useEffect(() => {
    if (denied && projectId) reportAccessLost(projectId);
  }, [denied, projectId]);

  if (state.status === 'checking') return <CheckingAccess variant="workspace" />;
  if (state.status === 'denied') return <AccessDenied denial={state.denial} variant="workspace" />;
  if (state.status === 'unverified') return <AccessProblem error={state.error} onRetry={retry} variant="workspace" />;

  const project = state.data;
  // US-7: the role is the backend's (`projects` → role). The backend refuses others anyway.
  const isOwner = project.role === 'OWNER';
  const roleLabel = project.role ? ROLE_LABELS[project.role] : undefined;
  return (
    <TaskScreen title={project.name} refreshing={state.refreshing} onRefresh={refresh} testID="project-screen">
      <Text style={styles.subtitle} testID="project-subtitle">
        {project.isArchived
          ? ['Archived project', 'Read only', roleLabel].filter(Boolean).join(' · ')
          : ['Workspace', roleLabel].filter(Boolean).join(' · ')}
      </Text>
      {project.isArchived ? (
        <StatusNote announce testID="project-archived-note">
          Archived project · Read only. The Owner can restore it to allow changes.
        </StatusNote>
      ) : (
        <StatusNote announce testID="project-opened">{PROJECT_OPENED}</StatusNote>
      )}
      {project.boards.length === 0 ? <Text style={styles.note}>This project has no boards yet.</Text> : null}
      {project.boards.map((board) => (
        <ItemCard
          key={board.id}
          title={board.name}
          detail={`Board · ${project.name}`}
          testID={`board-${board.id}`}
          action={
            <CardButton
              label="Open board"
              accessibilityLabel={`Open board ${board.name}`}
              onPress={() => router.push({ pathname: '/boards/[boardId]', params: { boardId: board.id } })}
              testID={`open-board-${board.id}`}
            />
          }
        />
      ))}
      <ItemCard
        title="Project backlog"
        detail={BACKLOG_DETAIL}
        testID="project-backlog"
        action={
          <CardButton
            label="Open backlog"
            accessibilityLabel={`Open the backlog of ${project.name}`}
            onPress={() =>
              router.push({
                pathname: '/projects/[projectId]/backlog',
                params: { projectId: project.id, projectName: project.name },
              })
            }
            testID="open-backlog"
          />
        }
      />
      <Button
        label="Project timeline"
        variant="outline"
        size="lg"
        block
        style={styles.button}
        accessibilityLabel={`Project timeline of ${project.name}: saved dates and dependencies`}
        onPress={() => router.push({ pathname: '/projects/[projectId]/timeline', params: { projectId: project.id } })}
        testID="project-timeline-button"
      />
      <Button
        label="Project summary"
        variant="outline"
        size="lg"
        block
        style={styles.button}
        accessibilityLabel={`Project summary of ${project.name}: task status progress across all boards`}
        onPress={() => router.push({ pathname: '/projects/[projectId]/summary', params: { projectId: project.id } })}
        testID="project-summary-button"
      />
      <Button
        label="Finish forecast"
        variant="outline"
        size="lg"
        block
        style={styles.button}
        accessibilityLabel={`Finish forecast of ${project.name} from saved due dates`}
        onPress={() => router.push({ pathname: '/projects/[projectId]/forecast', params: { projectId: project.id } })}
        testID="project-forecast-button"
      />
      <Button
        label="Members"
        variant="outline"
        size="lg"
        block
        style={styles.button}
        accessibilityLabel={`Members of ${project.name}`}
        onPress={() => router.push({ pathname: '/projects/[projectId]/members', params: { projectId: project.id } })}
        testID="project-members-button"
      />
      {isOwner ? (
        // US-29: the workload is the owner's view (the backend's rule); others don't see the way in.
        <Button
          label="Team workload"
          variant="outline"
          size="lg"
          block
          style={styles.button}
          accessibilityLabel={`Team workload of ${project.name}`}
          onPress={() => router.push({ pathname: '/projects/[projectId]/workload', params: { projectId: project.id } })}
          testID="team-workload-button"
        />
      ) : null}
      {isOwner && !project.isArchived ? (
        <Button
          label="Create board"
          variant="outline"
          size="lg"
          block
          style={styles.button}
          onPress={() => router.push({ pathname: '/projects/[projectId]/boards/new', params: { projectId: project.id } })}
          testID="create-board-button"
        />
      ) : !isOwner ? (
        <Text style={styles.note} testID="owner-only-note">
          {ONLY_OWNER_CREATES_BOARDS}
        </Text>
      ) : null}
      {isOwner ? (
        <Button
          label={project.isArchived ? 'Restore project' : 'Archive project'}
          size="lg"
          block
          style={styles.button}
          onPress={() =>
            router.push({
              pathname: project.isArchived ? '/projects/[projectId]/restore' : '/projects/[projectId]/archive',
              params: { projectId: project.id },
            })
          }
          testID={project.isArchived ? 'restore-project-button' : 'archive-project-button'}
        />
      ) : null}
      <Button
        label={fromArchived === 'true' ? 'Back to archived projects' : 'Back to projects'}
        variant="outline"
        size="lg"
        block
        style={styles.button}
        onPress={back}
        testID="back-to-projects"
      />
    </TaskScreen>
  );
}

const styles = StyleSheet.create({
  subtitle: { fontSize: 14, lineHeight: 20, color: colors.mutedForeground, marginTop: -8 },
  note: { fontSize: 14, lineHeight: 20, color: colors.mutedForeground },
  button: { height: BUTTON_HEIGHT },
});
