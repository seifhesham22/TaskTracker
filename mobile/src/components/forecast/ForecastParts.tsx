import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  CALCULATING_FORECAST,
  CONFLICTS_NOTE,
  ESTIMATE_INCOMPLETE,
  FINISH_IN_PAST,
  FINISH_IN_PAST_DETAIL,
  FINISH_TASK_DETAIL,
  FORECAST_EXPLANATION,
  HOW_CALCULATED,
  INCOMPLETE_HINT,
  MISSING_DUE_DATE,
  NOT_A_PROMISE,
  NO_REMAINING_WORK,
  NO_REMAINING_WORK_DETAIL,
  OVERDUE_NOTE,
  PLANNED_FINISH_LABEL,
  conflictDetail,
  conflictLabel,
  conflictsHeading,
  dueLabel,
  hasWarning,
  missingDueDateCountLabel,
  overdueHeading,
  remainingTasksLabel,
  taskLabel,
  type ForecastTask,
  type ProjectForecast,
} from '../../domain/forecast';
import { formatScheduleDate } from '../../domain/taskSchedule';
import { colors, radius, touchTarget } from '../../theme/tokens';
import { BUTTON_HEIGHT, CardButton, ItemCard, StatusNote } from '../projects/ProjectParts';
import { Button, Skeleton } from '../ui';

export type OpenTask = (task: ForecastTask) => void;

/** “Calculating the project forecast…” and a grey block: no date, no status before the answer. */
export function ForecastLoading() {
  return (
    <View style={styles.stack} testID="forecast-loading">
      <StatusNote announce>{CALCULATING_FORECAST}</StatusNote>
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Skeleton width="100%" height={80} borderRadius={radius.lg} />
      </View>
    </View>
  );
}

/** One task of the forecast, opened on its own screen by its id. */
function TaskCard({
  task,
  detail,
  label,
  onOpen,
  testID,
}: {
  task: ForecastTask;
  detail: string;
  label: string;
  onOpen: OpenTask;
  testID: string;
}) {
  return (
    <ItemCard
      title={taskLabel(task)}
      detail={detail}
      testID={testID}
      action={
        <CardButton
          label={label}
          accessibilityLabel={`${label} ${task.readableId}, ${task.title}`}
          onPress={() => onOpen(task)}
          testID={`${testID}-open`}
        />
      }
    />
  );
}

/** CALCULATED: the backend's date, as a day, never called a delivery date. */
export function PlannedFinish({
  forecast,
  lastCalculated,
  onOpenTask,
}: {
  forecast: ProjectForecast;
  lastCalculated: string;
  onOpenTask: OpenTask;
}) {
  const date = formatScheduleDate(forecast.plannedFinishDate);
  const past = hasWarning(forecast, 'PLANNED_FINISH_IN_PAST');
  return (
    <View style={styles.stack} testID="forecast-calculated">
      <View
        accessible
        accessibilityLabel={`${PLANNED_FINISH_LABEL}: ${date}${past ? `. ${FINISH_IN_PAST}` : ''}`}
        style={styles.headline}
      >
        <Text style={styles.label}>{PLANNED_FINISH_LABEL}</Text>
        <Text style={styles.date} testID="forecast-finish-date">
          {date}
        </Text>
      </View>
      {past ? (
        <View style={styles.pastWarning} accessibilityRole="alert" testID="forecast-finish-in-past">
          <Text style={styles.pastTitle}>{FINISH_IN_PAST}</Text>
          <Text style={styles.pastDetail}>{FINISH_IN_PAST_DETAIL}</Text>
        </View>
      ) : null}
      <Text style={styles.muted} testID="forecast-basis">
        {`${NOT_A_PROMISE}. ${remainingTasksLabel(forecast.remainingTaskCount)}`}
      </Text>
      <Text style={styles.small} testID="forecast-last-calculated">
        {lastCalculated}
      </Text>
      {forecast.finishTask ? (
        <TaskCard
          task={forecast.finishTask}
          detail={FINISH_TASK_DETAIL}
          label="View task"
          onOpen={onOpenTask}
          testID="forecast-finish-task"
        />
      ) : null}
    </View>
  );
}

/** INCOMPLETE: which remaining tasks have no due date, each to open. No date at all. */
export function IncompleteEstimate({
  forecast,
  lastCalculated,
  onOpenTask,
}: {
  forecast: ProjectForecast;
  lastCalculated: string;
  onOpenTask: OpenTask;
}) {
  return (
    <View style={styles.stack} testID="forecast-incomplete">
      <StatusNote announce testID="forecast-incomplete-status">
        {ESTIMATE_INCOMPLETE}
      </StatusNote>
      <Text style={styles.lead} testID="forecast-missing-count">
        {`${missingDueDateCountLabel(forecast.missingDueDateCount)} ${INCOMPLETE_HINT}`}
      </Text>
      <Text style={styles.small} testID="forecast-last-calculated">
        {lastCalculated}
      </Text>
      {forecast.missingDueDateTasks.map((task) => (
        <TaskCard
          key={task.id}
          task={task}
          detail={MISSING_DUE_DATE}
          label="Open task"
          onOpen={onOpenTask}
          testID={`forecast-missing-${task.id}`}
        />
      ))}
    </View>
  );
}

/** NO_REMAINING_WORK: said as it is, with no date and not today. */
export function NoRemainingWork({ lastCalculated, onViewTasks }: { lastCalculated: string; onViewTasks: () => void }) {
  return (
    <View style={styles.stack} testID="forecast-no-remaining-work">
      <StatusNote announce testID="forecast-no-work-status">
        {NO_REMAINING_WORK}
      </StatusNote>
      <Text style={styles.lead}>{NO_REMAINING_WORK_DETAIL}</Text>
      <Text style={styles.small} testID="forecast-last-calculated">
        {lastCalculated}
      </Text>
      <Button label="View tasks" size="lg" block style={styles.button} onPress={onViewTasks} testID="forecast-view-tasks" />
    </View>
  );
}

/** OVERDUE_TASKS and DEPENDENCY_CONFLICTS, from the backend's codes and lists only. */
export function ForecastWarnings({ forecast, onOpenTask }: { forecast: ProjectForecast; onOpenTask: OpenTask }) {
  const overdue = hasWarning(forecast, 'OVERDUE_TASKS');
  const conflicts = hasWarning(forecast, 'DEPENDENCY_CONFLICTS');
  if (!overdue && !conflicts) return null;
  return (
    <View style={styles.stack} testID="forecast-warnings">
      {overdue ? (
        <View style={styles.stack} testID="forecast-overdue">
          <Text style={styles.sectionTitle} accessibilityRole="header">
            {overdueHeading(forecast.overdueCount)}
          </Text>
          <Text style={styles.muted}>{OVERDUE_NOTE}</Text>
          {forecast.overdueTasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              detail={`${dueLabel(task.dueDate)} · Overdue`}
              label="View task"
              onOpen={onOpenTask}
              testID={`forecast-overdue-${task.id}`}
            />
          ))}
        </View>
      ) : null}
      {conflicts ? (
        <View style={styles.stack} testID="forecast-conflicts">
          <Text style={styles.sectionTitle} accessibilityRole="header">
            {conflictsHeading(forecast.dependencyConflicts.length)}
          </Text>
          <Text style={styles.muted}>{CONFLICTS_NOTE}</Text>
          {forecast.dependencyConflicts.map((conflict) => {
            const id = `${conflict.blockingTask.id}-${conflict.blockedTask.id}`;
            return (
              <View key={id} style={styles.card} testID={`forecast-conflict-${id}`}>
                <Text style={styles.cardTitle}>{conflictLabel(conflict)}</Text>
                <Text style={styles.cardDetail}>{conflictDetail(conflict)}</Text>
                <View style={styles.cardActions}>
                  <CardButton
                    label={`Open ${conflict.blockedTask.readableId}`}
                    accessibilityLabel={`Open ${conflict.blockedTask.readableId}, ${conflict.blockedTask.title}`}
                    onPress={() => onOpenTask(conflict.blockedTask)}
                    testID={`forecast-conflict-${id}-blocked`}
                  />
                  <CardButton
                    label={`Open ${conflict.blockingTask.readableId}`}
                    accessibilityLabel={`Open ${conflict.blockingTask.readableId}, ${conflict.blockingTask.title}`}
                    onPress={() => onOpenTask(conflict.blockingTask)}
                    testID={`forecast-conflict-${id}-blocking`}
                  />
                </View>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

/** “How this is calculated”: opens the plain explanation of the backend's rule. */
export function HowCalculated({ onViewTasks }: { onViewTasks: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.stack}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((o) => !o)}
        style={({ pressed }) => [styles.toggle, open && styles.toggleOpen, pressed && styles.pressed]}
        testID="forecast-how-calculated"
      >
        <Text style={styles.toggleText}>{HOW_CALCULATED}</Text>
      </Pressable>
      {open ? (
        <>
          <Text style={styles.body} testID="forecast-explanation">
            {FORECAST_EXPLANATION}
          </Text>
          <Button
            label="View project tasks"
            variant="outline"
            size="lg"
            block
            style={styles.button}
            onPress={onViewTasks}
            testID="forecast-view-contributing"
          />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  headline: { gap: 4 },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.foreground },
  date: { fontSize: 36, lineHeight: 44, fontWeight: '700', color: colors.foreground },
  muted: { fontSize: 14, lineHeight: 20, color: colors.mutedForeground },
  small: { fontSize: 12, lineHeight: 16, color: colors.mutedForeground },
  lead: { fontSize: 16, lineHeight: 24, color: colors.foreground },
  body: { fontSize: 14, lineHeight: 20, color: colors.foreground },
  sectionTitle: { fontSize: 16, lineHeight: 24, fontWeight: '600', color: colors.foreground },
  pastWarning: {
    gap: 2,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.destructiveBorder,
    backgroundColor: colors.alertBackground,
  },
  pastTitle: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.destructive },
  pastDetail: { fontSize: 14, lineHeight: 20, color: colors.destructive },
  card: {
    padding: 12,
    gap: 2,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  cardTitle: { fontSize: 16, lineHeight: 24, fontWeight: '600', color: colors.foreground },
  cardDetail: { fontSize: 12, lineHeight: 16, color: colors.mutedForeground },
  cardActions: { marginTop: 10, gap: 8 },
  toggle: {
    minHeight: Math.max(BUTTON_HEIGHT, touchTarget),
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  toggleOpen: { backgroundColor: colors.muted },
  pressed: { opacity: 0.8 },
  toggleText: { fontSize: 16, lineHeight: 24, fontWeight: '500', color: colors.foreground },
  button: { height: BUTTON_HEIGHT },
});
