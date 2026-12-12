import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AccessProblem, CheckingAccess } from '../../../components/access/AccessScreens';
import { ErrorBanner, TaskScreen, breadcrumbFor } from '../../../components/task/TaskScreen';
import { Button, Skeleton } from '../../../components/ui';
import { BoardLoadError } from '../../../data/BoardRepository';
import {
  formatTaskHistoryTimestamp,
  taskHistoryAssigneeText,
  taskHistoryEntryTitle,
  taskHistoryFieldLabel,
  taskHistoryValue,
  type TaskHistoryChange,
  type TaskHistoryEntry,
  type TaskHistoryPage,
} from '../../../domain/taskHistory';
import { useTaskDetails } from '../../../hooks/useTaskDetails';
import { useTaskHistory } from '../../../hooks/useTaskHistory';
import type { TaskDetails } from '../../../domain/models';
import { colors, radius } from '../../../theme/tokens';

/** A read-only view of the backend history for one task (or subtask). */
export default function TaskHistoryScreen() {
  const { taskId, boardId, fromNotifications } = useLocalSearchParams<{
    taskId: string;
    boardId: string;
    fromNotifications?: string;
  }>();
  const router = useRouter();
  const { state: taskState, retry, recheck } = useTaskDetails(boardId, taskId);
  const unavailable = useCallback(() => { void recheck(); }, [recheck]);
  const hasCurrentTask = taskState.status === 'ready' && taskState.details.task.id.toLowerCase() === taskId?.toLowerCase();
  const history = useTaskHistory(taskId, hasCurrentTask, unavailable);

  const close = () => {
    if (router.canGoBack()) router.back();
    else if (fromNotifications === 'true') router.replace('/notifications');
    else if (taskId && boardId) router.replace({ pathname: '/tasks/[taskId]', params: { taskId, boardId } });
    else router.replace('/');
  };

  if (taskState.status === 'loading') return <CheckingAccess />;
  if (taskState.status === 'error') {
    return <AccessProblem error={taskState.error} revoked={taskState.revoked} onRetry={retry} />;
  }
  if (!hasCurrentTask) return <CheckingAccess />;
  if (history.state.status === 'unavailable') {
    return (
      <AccessProblem
        error={new BoardLoadError('notFound', 'This task history is unavailable.', 'task')}
        onRetry={retry}
      />
    );
  }

  const details = taskState.details;
  const heading = { title: 'Task history', subtitle: `${details.task.readableId} · ${details.task.title}` };
  if (history.state.status === 'loading' || history.state.status === 'error') {
    return (
      <TaskScreen title={heading.title} onClose={close} testID="task-history-screen">
        <Text style={styles.subtitle}>{heading.subtitle}</Text>
        <Text style={styles.caption}>Last 90 days · Latest changes first</Text>
        {history.state.status === 'error' ? (
          <>
            <ErrorBanner>{history.state.message}</ErrorBanner>
            <Button label="Try again" size="lg" block onPress={history.refresh} testID="history-retry" />
          </>
        ) : (
          <>
            <View style={styles.loadingNote}><Text style={styles.noteText}>Loading saved changes...</Text></View>
            <View style={styles.skeleton}><Skeleton width="100%" height={88} /><Skeleton width="100%" height={88} /></View>
          </>
        )}
      </TaskScreen>
    );
  }

  return (
    <HistoryView
      key={details.task.id}
      details={details}
      page={history.state.page}
      refreshing={history.state.refreshing}
      pageLoading={history.state.pageLoading}
      loadError={history.state.loadError}
      onClose={close}
      onRefresh={history.refresh}
      onPage={history.goToPage}
    />
  );
}

function HistoryView({
  details,
  page,
  refreshing,
  pageLoading,
  loadError,
  onClose,
  onRefresh,
  onPage,
}: {
  details: TaskDetails;
  page: TaskHistoryPage;
  refreshing: boolean;
  pageLoading: boolean;
  loadError: string | null;
  onClose: () => void;
  onRefresh: () => void;
  onPage: (page: number) => void;
}) {
  const [expanded, setExpanded] = useState<string[]>([]);
  const toggle = (key: string) => setExpanded((current) => current.includes(key)
    ? current.filter((value) => value !== key)
    : [...current, key]);
  const start = page.totalCount === 0 || page.items.length === 0 ? 0 : (page.page - 1) * page.pageSize + 1;
  const end = page.totalCount === 0 ? 0 : Math.min((page.page - 1) * page.pageSize + page.items.length, page.totalCount);

  return (
    <TaskScreen
      title="Task history"
      breadcrumb={breadcrumbFor(details.projectName, details.task.readableId)}
      onClose={onClose}
      refreshing={refreshing}
      onRefresh={onRefresh}
      testID="task-history-screen"
    >
      <Text style={styles.subtitle}>{details.task.readableId} · {details.task.title}</Text>
      <Text style={styles.caption}>Last 90 days · Latest changes first</Text>

      {loadError ? <ErrorBanner>{loadError}</ErrorBanner> : null}
      {page.totalCount === 0 ? (
        <View style={styles.note} testID="history-empty">
          <Text style={styles.noteText}>No changes in the last 90 days. Initial task creation is not included.</Text>
        </View>
      ) : (
        <View style={styles.list} testID="history-list">
          {page.items.map((entry) => (
            <HistoryCard key={entry.id} entry={entry} expanded={expanded} onToggle={toggle} />
          ))}
        </View>
      )}

      {page.totalCount > 0 ? (
        <>
          <Text style={styles.pageLabel} testID="history-range">{start}–{end} of {page.totalCount} retained entries</Text>
          {page.totalPages > 1 ? (
            <View style={styles.pagination}>
              <Button
                label="Newer"
                variant="outline"
                size="lg"
                block
                disabled={!page.hasPreviousPage || pageLoading}
                onPress={() => onPage(page.page - 1)}
                testID="history-newer"
              />
              <Button
                label="Older"
                variant="outline"
                size="lg"
                block
                disabled={!page.hasNextPage || pageLoading}
                onPress={() => onPage(page.page + 1)}
                testID="history-older"
              />
            </View>
          ) : null}
        </>
      ) : null}

      <Button
        label={pageLoading ? 'Loading...' : 'Refresh history'}
        variant="outline"
        size="lg"
        block
        disabled={refreshing || pageLoading}
        onPress={onRefresh}
        testID="history-refresh"
      />
      <Text style={styles.readOnly}>History cannot be edited or deleted by any role.</Text>
    </TaskScreen>
  );
}

function HistoryCard({
  entry,
  expanded,
  onToggle,
}: {
  entry: TaskHistoryEntry;
  expanded: string[];
  onToggle: (key: string) => void;
}) {
  return (
    <View style={styles.card} testID={`history-entry-${entry.id}`}>
      <Text style={styles.cardTitle}>{taskHistoryEntryTitle(entry)}</Text>
      <Text style={styles.meta}>{entry.actor?.email ?? 'User unavailable'} · {formatTaskHistoryTimestamp(entry.createdAt)}</Text>
      {entry.changes.map((change, index) => (
        <HistoryChange
          key={`${entry.id}-${index}`}
          entryId={entry.id}
          index={index}
          change={change}
          actor={entry.actor}
          expanded={expanded}
          onToggle={onToggle}
        />
      ))}
    </View>
  );
}

function HistoryChange({
  entryId,
  index,
  change,
  actor,
  expanded,
  onToggle,
}: {
  entryId: string;
  index: number;
  change: TaskHistoryChange;
  actor: TaskHistoryEntry['actor'];
  expanded: string[];
  onToggle: (key: string) => void;
}) {
  if (change.field === 'ASSIGNEE_ADDED' || change.field === 'ASSIGNEE_REMOVED') {
    return (
      <View style={styles.change}>
        <Text style={styles.field}>{taskHistoryFieldLabel(change.field)}</Text>
        <Text style={styles.value}>{taskHistoryAssigneeText(change, actor)}</Text>
      </View>
    );
  }

  return (
    <View style={styles.change}>
      <Text style={styles.field}>{taskHistoryFieldLabel(change.field)}</Text>
      <HistoryValue label="Before" value={taskHistoryValue(change.field, change.oldValue)} raw={change.oldValue} expandable={change.field === 'DESCRIPTION'} id={`${entryId}-${index}-old`} expanded={expanded} onToggle={onToggle} />
      <HistoryValue label="After" value={taskHistoryValue(change.field, change.newValue)} raw={change.newValue} expandable={change.field === 'DESCRIPTION'} id={`${entryId}-${index}-new`} expanded={expanded} onToggle={onToggle} />
    </View>
  );
}

function HistoryValue({
  label,
  value,
  raw,
  expandable,
  id,
  expanded,
  onToggle,
}: {
  label: string;
  value: string;
  raw: string | null;
  expandable: boolean;
  id: string;
  expanded: string[];
  onToggle: (key: string) => void;
}) {
  const isExpanded = expanded.includes(id);
  const canExpand = expandable && !!raw && raw.length > 180;
  return (
    <View style={styles.valueGroup}>
      <Text style={styles.valueLabel}>{label}</Text>
      <Text
        style={styles.value}
        numberOfLines={canExpand && !isExpanded ? 4 : undefined}
        testID={`history-value-${id}`}
      >
        {value}
      </Text>
      {canExpand ? (
        <Button
          label={isExpanded ? 'Collapse change' : 'View full change'}
          variant="outline"
          size="default"
          block
          onPress={() => onToggle(id)}
          testID={`history-expand-${id}`}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  subtitle: { fontSize: 14, lineHeight: 20, color: colors.mutedForeground },
  caption: { fontSize: 13, lineHeight: 18, color: colors.mutedForeground },
  loadingNote: { padding: 12, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.muted },
  skeleton: { gap: 12 },
  note: { paddingVertical: 10, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.muted },
  noteText: { color: colors.foreground, fontSize: 14, lineHeight: 20 },
  list: { gap: 8 },
  card: { gap: 6, padding: 12, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.card },
  cardTitle: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.foreground },
  meta: { fontSize: 12, lineHeight: 17, color: colors.mutedForeground },
  change: { gap: 4, paddingTop: 4 },
  field: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: colors.foreground },
  valueGroup: { gap: 2 },
  valueLabel: { fontSize: 12, lineHeight: 16, color: colors.mutedForeground },
  value: { fontSize: 14, lineHeight: 20, color: colors.foreground, flexShrink: 1 },
  pageLabel: { fontSize: 12, lineHeight: 18, color: colors.mutedForeground },
  pagination: { flexDirection: 'row', gap: 8 },
  readOnly: { fontSize: 12, lineHeight: 18, color: colors.mutedForeground },
});
