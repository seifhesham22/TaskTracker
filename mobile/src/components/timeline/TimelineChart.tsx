import { useEffect, useRef } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from 'react-native';

import {
  HEADER_HEIGHT,
  LABEL_COLUMN,
  NO_DUE_DATE,
  ROW_HEIGHT,
  STATUS_LABELS,
  dateKind,
  dayOfMonth,
  isClosed,
  linkPoints,
  linksOf,
  shortDates,
  shortDay,
  spokenDates,
  taskSpan,
  type Point,
  type ProjectTimeline,
  type TimelineTask,
} from '../../domain/timeline';
import type { TimelineViewport } from '../../hooks/useTimelineViewport';
import { colors, radius } from '../../theme/tokens';

const BAR_HEIGHT = 18;
const MIN_TARGET = 44;
const DIAMOND = 12;

/** Grey for done, light for cancelled, dark for open work: the saved status, shown as it is. */
function barColors(task: TimelineTask) {
  if (task.status === 'DONE') return { fill: colors.ring, border: colors.ring };
  if (task.status === 'CANCELLED') return { fill: colors.skeleton, border: colors.ring };
  return { fill: colors.primary, border: colors.primary };
}

/** Where a task is drawn, in pixels from the start of the drawn range. */
function placement(task: TimelineTask, rangeStart: number, px: number, lastVisible: number) {
  const kind = dateKind(task);
  const [a, b] = taskSpan(task)!;
  const x = (day: number) => (day - rangeStart) * px;
  if (kind === 'both') {
    const left = x(a) + 1;
    const width = Math.max(6, (b - a + 1) * px - 2);
    return { kind, left, width, start: left, end: left + width };
  }
  if (kind === 'dueOnly') {
    const center = x(a) + px / 2;
    return { kind, left: center - DIAMOND / 2, width: DIAMOND, start: center - DIAMOND / 2, end: center + DIAMOND / 2 };
  }
  // Start only: an open bar from the saved start to the edge of the view, not to any due date.
  const left = x(a) + 1;
  const width = Math.max(px - 2, (Math.max(lastVisible, a) - a + 1) * px - 2);
  return { kind, left, width, start: left, end: left + 4 };
}

/**
 * US-21: the Gantt chart. Task labels stay on the left; the dates scroll sideways under them.
 * Each dated task is one row: a bar from its saved start to its saved due day (both included), a
 * diamond on the due day when only that is saved, an open dashed bar from the start when only that
 * is saved. The arrows are the backend's dependencies, from the blocking task to the blocked one.
 */
export function TimelineChart({
  timeline,
  rows,
  viewport,
  onOpenTask,
}: {
  timeline: ProjectTimeline;
  rows: TimelineTask[];
  viewport: TimelineViewport;
  onOpenTask: (taskId: string) => void;
}) {
  const scroll = useRef<ScrollViewInstance>(null);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { range, px, scale, first, last, today, offsetX, scrollKey } = viewport;
  const columns = scale === 'days' ? range[1] - range[0] + 1 : (range[1] - range[0] + 1) / 7;
  const columnWidth = scale === 'days' ? px : px * 7;
  const contentWidth = columns * columnWidth;
  const height = rows.length * ROW_HEIGHT;

  // Buttons and a grown range move the view; a swipe has already put it there.
  useEffect(() => {
    scroll.current?.scrollTo({ x: offsetX, y: 0, animated: false });
  }, [offsetX, scrollKey]);
  useEffect(
    () => () => {
      if (settle.current) clearTimeout(settle.current);
    },
    [],
  );

  const settled = (event: NativeSyntheticEvent<NativeScrollEvent>) => viewport.onScrolled(event.nativeEvent.contentOffset.x);
  // A drag that ends without a fling has no momentum event: settle it a moment later.
  const endDrag = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = event.nativeEvent.contentOffset.x;
    if (settle.current) clearTimeout(settle.current);
    settle.current = setTimeout(() => viewport.onScrolled(x), 250);
  };
  const beginMomentum = () => {
    if (settle.current) clearTimeout(settle.current);
  };

  const rowIndex = new Map(rows.map((t, i) => [t.id, i]));
  const places = new Map(rows.map((t) => [t.id, placement(t, range[0], px, last)]));
  const centerY = (i: number) => i * ROW_HEIGHT + ROW_HEIGHT / 2;
  const drawn = timeline.dependencies.filter((d) => rowIndex.has(d.blockingTaskId) && rowIndex.has(d.blockedTaskId));

  return (
    <View style={styles.card} testID="timeline-chart">
      <View style={styles.labels}>
        <View style={styles.header}>
          <Text style={styles.headerText}>Task</Text>
        </View>
        {rows.map((task) => (
          <RowLabel key={task.id} task={task} timeline={timeline} onPress={() => onOpenTask(task.id)} />
        ))}
      </View>
      <View style={styles.dates} onLayout={(e) => viewport.setWidth(e.nativeEvent.layout.width)}>
        <ScrollView
          ref={scroll}
          horizontal
          showsHorizontalScrollIndicator={false}
          snapToInterval={columnWidth}
          decelerationRate="fast"
          contentOffset={{ x: offsetX, y: 0 }}
          onMomentumScrollBegin={beginMomentum}
          onMomentumScrollEnd={settled}
          onScrollEndDrag={endDrag}
          accessibilityLabel={`Dates, ${viewport.label}`}
          testID="timeline-dates"
        >
          <View style={{ width: contentWidth }}>
            <View style={styles.headerRow} importantForAccessibility="no-hide-descendants">
              {Array.from({ length: columns }, (_, i) => {
                const day = range[0] + (scale === 'days' ? i : i * 7);
                const isToday = scale === 'days' ? day === today : today >= day && today < day + 7;
                return (
                  <View key={day} style={[styles.headerCell, { left: i * columnWidth, width: columnWidth }]}>
                    <Text style={[styles.headerText, isToday && styles.today]} testID={`timeline-column-${day}`}>
                      {scale === 'days' ? String(dayOfMonth(day)) : shortDay(day)}
                    </Text>
                  </View>
                );
              })}
            </View>
            <View style={{ height }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
              {Array.from({ length: columns }, (_, i) => (
                <View key={i} style={[styles.gridLine, { left: i * columnWidth }]} />
              ))}
              {today >= range[0] && today <= range[1] ? (
                <View
                  style={[
                    styles.todayColumn,
                    scale === 'days'
                      ? { left: (today - range[0]) * px, width: px }
                      : { left: (today - range[0]) * px, width: Math.max(2, px) },
                  ]}
                />
              ) : null}
              {rows.map((task, i) => (
                <View key={task.id} style={[styles.rowLine, { top: (i + 1) * ROW_HEIGHT - 1 }]} />
              ))}
              {drawn.map((d) => {
                const from = places.get(d.blockingTaskId)!;
                const to = places.get(d.blockedTaskId)!;
                return (
                  <LinkArrow
                    key={`${d.blockingTaskId}-${d.blockedTaskId}`}
                    from={{ x: from.end, y: centerY(rowIndex.get(d.blockingTaskId)!) }}
                    to={{ x: to.start, y: centerY(rowIndex.get(d.blockedTaskId)!) }}
                    testID={`timeline-link-${d.blockingTaskId}-${d.blockedTaskId}`}
                  />
                );
              })}
              {rows.map((task, i) => (
                <Bar
                  key={task.id}
                  task={task}
                  top={i * ROW_HEIGHT}
                  place={places.get(task.id)!}
                  onPress={() => onOpenTask(task.id)}
                />
              ))}
            </View>
          </View>
        </ScrollView>
        {rows.map((task, i) => {
          const [a, b] = taskSpan(task)!;
          const kind = dateKind(task);
          const after = a > last;
          const before = kind !== 'startOnly' && b < first;
          if (!after && !before) return null;
          return (
            <Pressable
              key={task.id}
              accessibilityRole="button"
              accessibilityLabel={`${task.readableId} is ${after ? 'later' : 'earlier'}: ${spokenDates(task)}. Show it.`}
              onPress={() => viewport.showDay(a)}
              style={[styles.edge, after ? styles.edgeRight : styles.edgeLeft, { top: HEADER_HEIGHT + i * ROW_HEIGHT + (ROW_HEIGHT - MIN_TARGET) / 2 }]}
              testID={`timeline-${after ? 'later' : 'earlier'}-${task.id}`}
            >
              <Text style={styles.edgeText}>{after ? '›' : '‹'}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const LINE = 1.5;

/**
 * One dependency arrow, drawn as thin views along its horizontal and vertical steps and a small
 * triangle into the blocked task. Plain views on purpose: an SVG canvas as large as the whole chart
 * is drawn into one bitmap on Android, which runs out of memory on a real project's timeline.
 */
function LinkArrow({ from, to, testID }: { from: Point; to: Point; testID: string }) {
  const points = linkPoints(from, to);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" testID={testID}>
      {points.slice(1).map((q, i) => {
        const p = points[i];
        const horizontal = p.y === q.y;
        const style = horizontal
          ? { left: Math.min(p.x, q.x) - LINE / 2, top: p.y - LINE / 2, width: Math.abs(q.x - p.x) + LINE, height: LINE }
          : { left: p.x - LINE / 2, top: Math.min(p.y, q.y) - LINE / 2, width: LINE, height: Math.abs(q.y - p.y) + LINE };
        return <View key={i} style={[styles.linkLine, style]} testID={`${testID}-step-${i}`} />;
      })}
      <View style={[styles.arrowHead, { left: to.x - 6, top: to.y - 4 }]} />
    </View>
  );
}

/** The task's name at the left of its row: readable id, title and, for one saved date, which one. */
function RowLabel({ task, timeline, onPress }: { task: TimelineTask; timeline: ProjectTimeline; onPress: () => void }) {
  const kind = dateKind(task);
  const links = linksOf(timeline, task.id);
  const parent = task.parentTaskId ? timeline.tasks.find((t) => t.id === task.parentTaskId) : null;
  const spoken = [
    `${task.readableId} ${task.title}`,
    spokenDates(task),
    STATUS_LABELS[task.status],
    parent ? `subtask of ${parent.readableId}` : null,
    links.blockedBy.length ? `blocked by ${links.blockedBy.map((t) => t.readableId).join(', ')}` : null,
    links.blocks.length ? `blocks ${links.blocks.map((t) => t.readableId).join(', ')}` : null,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityHint="Shows its saved dates and links."
      onPress={onPress}
      style={({ pressed }) => [styles.label, pressed && styles.pressed]}
      testID={`timeline-row-${task.id}`}
    >
      <Text style={styles.labelId} numberOfLines={1}>
        {[parent ? `↳ ${task.readableId}` : task.readableId, isClosed(task.status) ? STATUS_LABELS[task.status] : null]
          .filter(Boolean)
          .join(' · ')}
      </Text>
      <Text
        style={[styles.labelTitle, task.status === 'CANCELLED' && styles.cancelled]}
        numberOfLines={kind === 'both' ? 2 : 1}
      >
        {task.title}
      </Text>
      {kind !== 'both' ? (
        <Text style={styles.labelDates} numberOfLines={1}>
          {shortDates(task)}
        </Text>
      ) : null}
    </Pressable>
  );
}

function Bar({
  task,
  top,
  place,
  onPress,
}: {
  task: TimelineTask;
  top: number;
  place: ReturnType<typeof placement>;
  onPress: () => void;
}) {
  const tint = barColors(task);
  // A touch area at least 44 wide around the mark, however short the task is.
  const pad = Math.max(0, (MIN_TARGET - place.width) / 2);
  const left = place.left - pad;
  const shape =
    place.kind === 'dueOnly' ? (
      <View
        style={[styles.diamond, { left: pad, backgroundColor: tint.fill, borderColor: tint.border }]}
        testID={`timeline-due-marker-${task.id}`}
      />
    ) : place.kind === 'startOnly' ? (
      <View style={[styles.openBar, { left: pad, width: place.width, borderColor: tint.border }]} testID={`timeline-open-bar-${task.id}`}>
        <View style={[styles.startDot, { backgroundColor: tint.fill }]} />
        {place.width >= 84 ? (
          <Text style={styles.openBarText} numberOfLines={1}>
            {NO_DUE_DATE}
          </Text>
        ) : null}
      </View>
    ) : (
      <View
        style={[styles.bar, { left: pad, width: place.width, backgroundColor: tint.fill, borderColor: tint.border }]}
        testID={`timeline-bar-shape-${task.id}`}
      />
    );
  return (
    <Pressable
      onPress={onPress}
      style={[styles.barTarget, { top, left, width: place.width + pad * 2 }]}
      testID={`timeline-bar-${task.id}`}
    >
      {shape}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    backgroundColor: colors.card,
    overflow: 'hidden',
  },
  labels: { width: LABEL_COLUMN, borderRightWidth: 1, borderRightColor: colors.border },
  header: { height: HEADER_HEIGHT, justifyContent: 'center', paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  headerText: { fontSize: 12, lineHeight: 16, color: colors.mutedForeground },
  today: { fontWeight: '700', color: colors.foreground },
  label: {
    height: ROW_HEIGHT,
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  pressed: { backgroundColor: colors.muted },
  labelId: { fontSize: 12, lineHeight: 16, color: colors.mutedForeground },
  labelTitle: { fontSize: 13, lineHeight: 16, color: colors.foreground },
  labelDates: { fontSize: 11, lineHeight: 14, fontStyle: 'italic', color: colors.mutedForeground },
  cancelled: { textDecorationLine: 'line-through', color: colors.mutedForeground },
  dates: { flex: 1 },
  headerRow: { height: HEADER_HEIGHT, borderBottomWidth: 1, borderBottomColor: colors.border },
  headerCell: { position: 'absolute', top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  gridLine: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: colors.muted },
  rowLine: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: colors.border },
  linkLine: { position: 'absolute', backgroundColor: colors.mutedForeground },
  arrowHead: {
    position: 'absolute',
    width: 0,
    height: 0,
    borderTopWidth: 4,
    borderBottomWidth: 4,
    borderLeftWidth: 6,
    borderTopColor: 'transparent',
    borderBottomColor: 'transparent',
    borderLeftColor: colors.mutedForeground,
  },
  todayColumn: { position: 'absolute', top: 0, bottom: 0, backgroundColor: 'rgba(23,23,23,0.05)' },
  barTarget: { position: 'absolute', height: ROW_HEIGHT },
  bar: {
    position: 'absolute',
    top: (ROW_HEIGHT - BAR_HEIGHT) / 2,
    height: BAR_HEIGHT,
    borderRadius: 4,
    borderWidth: 1,
  },
  diamond: {
    position: 'absolute',
    top: (ROW_HEIGHT - DIAMOND) / 2,
    width: DIAMOND,
    height: DIAMOND,
    borderWidth: 1,
    transform: [{ rotate: '45deg' }],
  },
  openBar: {
    position: 'absolute',
    top: (ROW_HEIGHT - BAR_HEIGHT) / 2,
    height: BAR_HEIGHT,
    borderRadius: 4,
    borderWidth: 1,
    borderStyle: 'dashed',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 3,
    overflow: 'hidden',
  },
  startDot: { width: 6, height: 6, borderRadius: 3 },
  openBarText: { fontSize: 10, lineHeight: 12, color: colors.mutedForeground },
  edge: {
    position: 'absolute',
    width: 32,
    height: MIN_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.9)',
  },
  edgeRight: { right: 0 },
  edgeLeft: { left: 0 },
  edgeText: { fontSize: 20, lineHeight: 24, color: colors.mutedForeground },
});
