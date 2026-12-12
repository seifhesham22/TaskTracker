import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { ErrorBanner, TaskScreen } from '../components/task/TaskScreen';
import { Button, Skeleton } from '../components/ui';
import { formatNotificationTimestamp, notificationDateChangeText, notificationDescription, notificationSupportingNote, notificationTitle } from '../domain/notifications';
import type { NotificationItem } from '../domain/notifications';
import { useNotifications } from '../hooks/useNotifications';
import { colors, radius } from '../theme/tokens';

export default function NotificationsScreen() {
  const router = useRouter();
  const { state, refresh, retry, goToPage } = useNotifications();

  if (state.status === 'loading') {
    return (
      <TaskScreen title="Notifications" testID="notifications-screen">
        <Text style={styles.subtitle}>Your activity · Newest first</Text>
        <View style={styles.note}><Text style={styles.noteText}>Loading your notifications...</Text></View>
        <View style={styles.skeleton}><Skeleton width="100%" height={110} /><Skeleton width="100%" height={110} /></View>
      </TaskScreen>
    );
  }

  if (state.status === 'error') {
    return (
      <TaskScreen title="Notifications" testID="notifications-screen">
        <Text style={styles.subtitle}>Your activity · Newest first</Text>
        <ErrorBanner>{state.message}</ErrorBanner>
        <Button label="Try again" size="lg" block onPress={retry} testID="notifications-retry" />
      </TaskScreen>
    );
  }

  const { page } = state;
  const start = page.items.length > 0 ? (page.page - 1) * page.pageSize + 1 : 0;
  const end = page.items.length > 0 ? Math.min((page.page - 1) * page.pageSize + page.items.length, page.totalCount) : 0;

  return (
    <TaskScreen
      title="Notifications"
      refreshing={state.refreshing}
      onRefresh={refresh}
      testID="notifications-screen"
    >
      <Text style={styles.subtitle}>Your activity · Newest first</Text>
      {state.notice ? <View style={styles.note} accessibilityRole="alert"><Text style={styles.noteText}>{state.notice}</Text></View> : null}
      {state.refreshFailed ? <ErrorBanner>Couldn’t refresh. Showing the last loaded activity.</ErrorBanner> : null}
      {state.pageError ? (
        <>
          <ErrorBanner>{state.pageError}</ErrorBanner>
          <Button label="Refresh notifications" variant="outline" size="lg" block onPress={refresh} testID="notifications-page-retry" />
        </>
      ) : null}

      {page.totalCount === 0 ? (
        <View style={styles.note} testID="notifications-empty">
          <Text style={styles.noteText}>No notifications yet. Relevant task updates will appear here.</Text>
        </View>
      ) : page.items.length > 0 ? (
        <View style={styles.list} testID="notifications-list">
          {page.items.map((item) => (
            <NotificationCard
              key={item.id}
              item={item}
              onOpen={() => {
                if (!item.task) return;
                router.push({
                  pathname: '/tasks/[taskId]',
                  params: {
                    taskId: item.task.id,
                    boardId: item.task.boardId,
                    projectId: item.task.projectId,
                    fromNotifications: 'true',
                  },
                });
              }}
            />
          ))}
        </View>
      ) : (
        <View style={styles.note} testID="notifications-page-empty">
          <Text style={styles.noteText}>No notifications on this page.</Text>
        </View>
      )}

      {page.totalCount > 0 ? (
        <>
          <Text style={styles.range} testID="notifications-range">{start}–{end} of {page.totalCount} notifications</Text>
          {page.totalPages > 1 ? (
            <View style={styles.pagination}>
              <Button
                label="Newer"
                variant="outline"
                size="lg"
                style={styles.pageButton}
                disabled={!page.hasPreviousPage || state.pageLoading}
                onPress={() => goToPage(page.page - 1)}
                testID="notifications-newer"
              />
              <Button
                label="Older"
                variant="outline"
                size="lg"
                style={styles.pageButton}
                disabled={!page.hasNextPage || state.pageLoading}
                onPress={() => goToPage(page.page + 1)}
                testID="notifications-older"
              />
            </View>
          ) : null}
        </>
      ) : null}

      <Button
        label={state.refreshing ? 'Refreshing notifications...' : 'Refresh notifications'}
        variant="outline"
        size="lg"
        block
        loading={state.refreshing}
        disabled={state.refreshing}
        onPress={refresh}
        testID="notifications-refresh"
      />
    </TaskScreen>
  );
}

function NotificationCard({ item, onOpen }: { item: NotificationItem; onOpen: () => void }) {
  const availableTask = item.task;
  const isDateChange = item.type === 'TASK_DATES_CHANGED';
  const details = availableTask ? item.dateChanges.map(notificationDateChangeText) : [];

  return (
    <View style={styles.card} testID={`notification-${item.id}`}>
      <Text style={styles.title}>{notificationTitle(item.type)}</Text>
      <Text style={styles.meta}>
        {availableTask ? `${availableTask.projectName} · ` : ''}{formatNotificationTimestamp(item.createdAt)}
      </Text>
      {availableTask ? <Text style={styles.taskLine}>{availableTask.readableId} · {availableTask.title}</Text> : null}
      <Text style={styles.actor}>{item.actor?.email ?? 'User unavailable'}</Text>
      {availableTask ? (
        isDateChange && details.length > 0
          ? details.map((detail, index) => <Text style={styles.description} key={`${item.id}-date-${index}`}>{detail}</Text>)
          : <Text style={styles.description}>{notificationDescription(item.type)}</Text>
      ) : (
        <Text style={styles.unavailable}>This task is no longer available.</Text>
      )}
      {availableTask && notificationSupportingNote(item.type) ? (
        <View style={styles.supportNote}><Text style={styles.supportNoteText}>{notificationSupportingNote(item.type)}</Text></View>
      ) : null}
      {availableTask ? (
        <Button
          label={item.type === 'BLOCKING_TASK_DONE' || item.type === 'BLOCKING_TASK_REOPENED' ? 'Open blocking task' : 'Open task'}
          variant="outline"
          size="lg"
          block
          onPress={onOpen}
          testID={`open-notification-task-${item.id}`}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  subtitle: { fontSize: 14, lineHeight: 20, color: colors.mutedForeground },
  note: { paddingVertical: 10, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.muted },
  noteText: { fontSize: 14, lineHeight: 20, color: colors.foreground },
  skeleton: { gap: 12 },
  list: { gap: 10 },
  card: { gap: 4, padding: 12, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.card },
  title: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.foreground },
  meta: { fontSize: 12, lineHeight: 17, color: colors.mutedForeground },
  taskLine: { fontSize: 13, lineHeight: 18, color: colors.foreground },
  actor: { fontSize: 13, lineHeight: 18, color: colors.foreground },
  description: { fontSize: 13, lineHeight: 18, color: colors.foreground },
  unavailable: { fontSize: 13, lineHeight: 18, color: colors.mutedForeground },
  supportNote: { marginTop: 6, paddingVertical: 8, paddingHorizontal: 10, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.muted },
  supportNoteText: { fontSize: 12, lineHeight: 17, color: colors.foreground },
  range: { fontSize: 12, lineHeight: 18, color: colors.mutedForeground },
  pagination: { flexDirection: 'row', gap: 8 },
  pageButton: { flex: 1 },
});
