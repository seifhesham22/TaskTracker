import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { NOT_SET, formatScheduleDate } from '../../domain/taskSchedule';
import {
  BOTH_DATES_NOT_SET,
  LOADING_TIMELINE,
  SCALE_LABELS,
  STATUS_LABELS,
  linksOf,
  shortDates,
  undatedCountLabel,
  type ProjectTimeline,
  type TimelineScale,
  type TimelineTask,
} from '../../domain/timeline';
import { colors, radius, touchTarget } from '../../theme/tokens';
import { Icon } from '../icons';
import { BUTTON_HEIGHT, CardButton, ItemCard, StatusNote } from '../projects/ProjectParts';
import { DateField } from '../task/DateField';
import { Button, Skeleton } from '../ui';

const noChange = () => {};

/** “Loading saved dates and dependencies…” and a grey block: no bar or arrow before the answer. */
export function TimelineLoading() {
  return (
    <View style={styles.stack} testID="timeline-loading">
      <StatusNote announce>{LOADING_TIMELINE}</StatusNote>
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Skeleton width="100%" height={240} borderRadius={radius.lg} />
      </View>
    </View>
  );
}

/** “‹ Previous”, “Today”, “Next ›”: they move the view, never a date. */
export function RangeButtons({
  label,
  onPrevious,
  onToday,
  onNext,
}: {
  label: string;
  onPrevious: () => void;
  onToday: () => void;
  onNext: () => void;
}) {
  return (
    <View style={styles.rangeRow}>
      <Button
        label="‹ Previous"
        variant="outline"
        size="lg"
        style={styles.rangeButton}
        accessibilityLabel={`Previous dates. Showing ${label}`}
        onPress={onPrevious}
        testID="timeline-previous"
      />
      <Button label="Today" variant="outline" size="lg" style={styles.rangeButton} onPress={onToday} testID="timeline-today" />
      <Button
        label="Next ›"
        variant="outline"
        size="lg"
        style={styles.rangeButton}
        accessibilityLabel={`Next dates. Showing ${label}`}
        onPress={onNext}
        testID="timeline-next"
      />
    </View>
  );
}

/** “Scale: Days ⌄”: opens the two scales. Only how days are grouped changes. */
export function ScalePicker({ scale, onChange }: { scale: TimelineScale; onChange: (scale: TimelineScale) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.stack}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Scale: ${SCALE_LABELS[scale]}`}
        accessibilityHint="Shows the scales."
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((o) => !o)}
        style={({ pressed }) => [styles.outlineBox, pressed && styles.pressed]}
        testID="timeline-scale"
      >
        <Text style={styles.outlineText}>{`Scale: ${SCALE_LABELS[scale]}`}</Text>
        <Icon name="chevron-down" size={16} />
      </Pressable>
      {open ? (
        <View style={styles.menu} accessibilityRole="radiogroup" testID="timeline-scale-options">
          {(['days', 'weeks'] as const).map((option) => (
            <Pressable
              key={option}
              accessibilityRole="radio"
              accessibilityState={{ checked: option === scale }}
              onPress={() => {
                setOpen(false);
                onChange(option);
              }}
              style={({ pressed }) => [styles.menuItem, pressed && styles.pressed]}
              testID={`timeline-scale-${option}`}
            >
              <Text style={styles.outlineText}>{SCALE_LABELS[option]}</Text>
              {option === scale ? <Icon name="check" size={16} /> : null}
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/**
 * A task opened from its row or bar (design: “Open a task from its bar”): its saved dates exactly
 * as the chart drew them, and the tasks it is linked to. Open task goes to the task's own screen.
 */
export function TaskPreview({
  timeline,
  task,
  projectName,
  onOpenTask,
  onOpenLinked,
  onBack,
  status,
}: {
  timeline: ProjectTimeline;
  task: TimelineTask;
  projectName: string;
  /** The refresh notes, under the task's name as on the chart. */
  status?: ReactNode;
  onOpenTask: (task: TimelineTask) => void;
  onOpenLinked: (taskId: string) => void;
  onBack: () => void;
}) {
  const links = linksOf(timeline, task.id);
  const parent = task.parentTaskId ? timeline.tasks.find((t) => t.id === task.parentTaskId) : null;
  return (
    <View style={styles.stack} testID="timeline-preview">
      <Text style={styles.subtitle} testID="timeline-preview-subtitle">
        {[task.readableId, projectName].join(' · ')}
      </Text>
      {status}
      <Text style={styles.meta} testID="timeline-preview-status">
        {[STATUS_LABELS[task.status], parent ? `Subtask of ${parent.readableId}` : null].filter(Boolean).join(' · ')}
      </Text>
      <View style={styles.field}>
        <Text style={styles.fieldLabel}>Planned start date</Text>
        <DateField
          label="Planned start date"
          value={task.startDate}
          onChange={noChange}
          readOnly
          placeholder={NOT_SET}
          formatValue={formatScheduleDate}
          testID="timeline-preview-start"
        />
      </View>
      <View style={styles.field}>
        <Text style={styles.fieldLabel}>Due date</Text>
        <DateField
          label="Due date"
          value={task.dueDate}
          onChange={noChange}
          readOnly
          placeholder={NOT_SET}
          formatValue={formatScheduleDate}
          testID="timeline-preview-due"
        />
      </View>
      {links.blockedBy.map((other) => (
        <LinkCard
          key={`by-${other.id}`}
          heading={`Blocked by ${other.readableId}`}
          task={other}
          action="Open prerequisite"
          onPress={() => onOpenLinked(other.id)}
          testID={`timeline-blocked-by-${other.id}`}
        />
      ))}
      {links.blocks.map((other) => (
        <LinkCard
          key={`blocks-${other.id}`}
          heading={`Blocks ${other.readableId}`}
          task={other}
          action="Open blocked task"
          onPress={() => onOpenLinked(other.id)}
          testID={`timeline-blocks-${other.id}`}
        />
      ))}
      <Button
        label="Open task"
        size="lg"
        block
        style={styles.button}
        accessibilityLabel={`Open task ${task.readableId}`}
        onPress={() => onOpenTask(task)}
        testID="timeline-open-task"
      />
      <Button label="Back to timeline" variant="outline" size="lg" block style={styles.button} onPress={onBack} testID="back-to-timeline" />
    </View>
  );
}

function LinkCard({
  heading,
  task,
  action,
  onPress,
  testID,
}: {
  heading: string;
  task: TimelineTask;
  action: string;
  onPress: () => void;
  testID: string;
}) {
  return (
    <View style={styles.linkCard} testID={testID}>
      <Text style={styles.linkHeading}>{heading}</Text>
      <Text style={styles.meta}>{`${task.title} · ${shortDates(task)}`}</Text>
      <CardButton label={action} accessibilityLabel={`${action} ${task.readableId}`} onPress={onPress} />
    </View>
  );
}

/** The tasks with neither date: listed, never drawn (design: “Tasks without dates”). */
export function UndatedTasks({
  timeline,
  tasks,
  onOpenTask,
  onBack,
}: {
  timeline: ProjectTimeline;
  tasks: TimelineTask[];
  onOpenTask: (task: TimelineTask) => void;
  onBack: () => void;
}) {
  return (
    <View style={styles.stack} testID="timeline-undated">
      <StatusNote announce testID="timeline-undated-count">
        {undatedCountLabel(tasks.length)}
      </StatusNote>
      {tasks.map((task) => {
        const links = linksOf(timeline, task.id);
        const linkText = [
          links.blockedBy.length ? `Blocked by ${links.blockedBy.map((t) => t.readableId).join(', ')}` : null,
          links.blocks.length ? `Blocks ${links.blocks.map((t) => t.readableId).join(', ')}` : null,
        ]
          .filter(Boolean)
          .join(' · ');
        return (
          <ItemCard
            key={task.id}
            title={`${task.readableId} · ${task.title}`}
            detail={BOTH_DATES_NOT_SET}
            extra={[STATUS_LABELS[task.status], linkText || null].filter(Boolean).join(' · ')}
            testID={`timeline-undated-${task.id}`}
            action={
              <CardButton
                label="Open task"
                accessibilityLabel={`Open task ${task.readableId}`}
                onPress={() => onOpenTask(task)}
                testID={`timeline-undated-open-${task.id}`}
              />
            }
          />
        );
      })}
      <Button label="Back to timeline" variant="outline" size="lg" block style={styles.button} onPress={onBack} testID="back-to-timeline" />
    </View>
  );
}

export const timelineStyles = StyleSheet.create({
  subtitle: { fontSize: 14, lineHeight: 20, color: colors.mutedForeground, marginTop: -8 },
  hint: { fontSize: 12, lineHeight: 16, color: colors.mutedForeground },
  button: { height: BUTTON_HEIGHT },
});

const styles = StyleSheet.create({
  ...timelineStyles,
  stack: { gap: 12 },
  meta: { fontSize: 12, lineHeight: 16, color: colors.mutedForeground },
  field: { gap: 8 },
  fieldLabel: { fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.foreground },
  rangeRow: { flexDirection: 'row', gap: 8 },
  rangeButton: { flex: 1, height: BUTTON_HEIGHT, paddingHorizontal: 4 },
  outlineBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: BUTTON_HEIGHT,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.background,
  },
  outlineText: { fontSize: 16, lineHeight: 24, fontWeight: '500', color: colors.foreground },
  pressed: { backgroundColor: colors.muted },
  menu: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, overflow: 'hidden' },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: touchTarget,
    paddingHorizontal: 16,
  },
  linkCard: {
    gap: 4,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    backgroundColor: colors.card,
  },
  linkHeading: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: colors.foreground },
});
