import {
  ColumnCategory,
  type ScheduleDependency,
  type TaskItem,
} from './models';
import { TASK_SCHEDULE_COPY, TaskScheduleDomain } from './taskSchedule';

export type GanttScale = 'days' | 'weeks';
export type GanttBarTone = 'done' | 'in_progress' | 'overdue' | 'planned';
export type GanttDateKind = 'range' | 'start_only' | 'due_only';

export interface GanttColumn {
  readonly key: string;
  readonly endKey: string;
  readonly label: string;
  readonly secondaryLabel: string;
  readonly ariaLabel: string;
  readonly isToday: boolean;
}

export interface GanttScheduledTask {
  readonly task: TaskItem;
  readonly startKey: string;
  readonly endKey: string;
  readonly rawStartKey: string | null;
  readonly rawDueKey: string | null;
  readonly isPartialDate: boolean;
  readonly dateKind: GanttDateKind;
  readonly tone: GanttBarTone;
  readonly dateRangeLabel: string;
}

export interface ClassifiedScheduleTasks {
  readonly datedTasks: readonly GanttScheduledTask[];
  readonly undatedTasks: readonly TaskItem[];
}

export interface GanttTaskRow {
  readonly rowIndex: number;
  readonly scheduled: GanttScheduledTask;
  readonly task: TaskItem;
  readonly isVisibleInWindow: boolean;
  readonly barLeftPct: number;
  readonly barWidthPct: number;
  readonly unclampedStartPct: number;
  readonly unclampedEndPct: number;
  readonly clippedLeft: boolean;
  readonly clippedRight: boolean;
  readonly prerequisiteCount: number;
  readonly blocksCount: number;
}

export interface GanttDependencyArrow {
  readonly id: string;
  readonly blockingTaskId: string;
  readonly blockedTaskId: string;
  readonly blockingReadableId: string;
  readonly blockedReadableId: string;
  readonly fromRowIndex: number;
  readonly toRowIndex: number;
  readonly fromXPct: number;
  readonly toXPct: number;
  readonly label: string;
}

export interface GanttPrerequisite {
  readonly task: TaskItem;
  readonly dateRangeLabel: string;
  readonly startFormatted: string;
  readonly dueFormatted: string;
}

export const GANTT_TIMELINE_COPY = {
  title: 'Project timeline',
  previousWeek: 'Previous week',
  today: 'Today',
  nextWeek: 'Next week',
  legend: 'Bars = saved planned dates · Arrows = finish-to-start dependencies',
  scaleLabel: 'Scale',
  scaleDays: 'Days',
  scaleWeeks: 'Weeks',
  mobileSwipeHelper: 'Swipe the date area to explore more days.',
  loading: 'Loading saved dates and dependencies…',
  refreshedBanner: '✓ Timeline refreshed from saved dates.',
  emptyScheduled:
    'No scheduled tasks yet. Tasks need planned dates to appear on the timeline.',
  viewTasks: 'View tasks',
  loadFailed: 'Couldn’t load the timeline. Your task dates are unchanged.',
  tryAgain: 'Try again',
  backToProject: 'Back to project',
  backToTimeline: 'Back to timeline',
  openTask: 'Open task',
  openPrerequisite: 'Open prerequisite',
  openUndatedTasks: 'Open undated tasks',
  undatedTitleSuffix: 'Undated tasks',
  undatedNotSet: 'Start date and due date: Not set',
  refreshTimeline: 'Refresh timeline',
} as const;

const MS_PER_DAY = 86_400_000;
const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const SHORT_WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * Pure domain service encapsulating UTC calendar-day timeline windowing,
 * bar geometry clamping, dependency routing, and undated task categorization.
 */
export class GanttTimelineDomain {
  public static getLocalTodayKey(now: Date = new Date()): string {
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  public static dateKeyToDayIndex(dateKey: string): number {
    const [y, m, d] = dateKey.split('-').map(Number);
    return Math.floor(Date.UTC(y, m - 1, d) / MS_PER_DAY);
  }

  public static dayIndexToDateKey(dayIndex: number): string {
    const utcDate = new Date(dayIndex * MS_PER_DAY);
    const year = utcDate.getUTCFullYear();
    const month = String(utcDate.getUTCMonth() + 1).padStart(2, '0');
    const day = String(utcDate.getUTCDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  public static addDays(dateKey: string, deltaDays: number): string {
    return GanttTimelineDomain.dayIndexToDateKey(
      GanttTimelineDomain.dateKeyToDayIndex(dateKey) + deltaDays
    );
  }

  public static getBarTone(task: TaskItem, now: Date = new Date()): GanttBarTone {
    if (task.status === ColumnCategory.Done) {
      return 'done';
    }
    if (TaskScheduleDomain.isTaskOverdue(task.dueDate, task.status, now)) {
      return 'overdue';
    }
    if (task.status === ColumnCategory.InProgress) {
      return 'in_progress';
    }
    return 'planned';
  }

  public static formatShortDayMonth(dateKey: string): string {
    const [, m, d] = dateKey.split('-').map(Number);
    return `${d} ${SHORT_MONTHS[m - 1]}`;
  }

  public static formatTaskDateRange(
    startDate?: string | null,
    dueDate?: string | null
  ): string {
    const startKey = TaskScheduleDomain.isoToDateKey(startDate);
    const dueKey = TaskScheduleDomain.isoToDateKey(dueDate);

    if (!startKey && !dueKey) {
      return TASK_SCHEDULE_COPY.notSet;
    }
    if (startKey && dueKey) {
      if (startKey === dueKey) {
        return TaskScheduleDomain.formatScheduleShortDate(startKey);
      }
      const [sy, sm, sd] = startKey.split('-').map(Number);
      const [dy, dm, dd] = dueKey.split('-').map(Number);
      if (sy === dy && sm === dm) {
        return `${sd}–${dd} ${SHORT_MONTHS[sm - 1]} ${sy}`;
      }
      if (sy === dy) {
        return `${sd} ${SHORT_MONTHS[sm - 1]}–${dd} ${SHORT_MONTHS[dm - 1]} ${sy}`;
      }
      return `${TaskScheduleDomain.formatScheduleShortDate(startKey)}–${TaskScheduleDomain.formatScheduleShortDate(dueKey)}`;
    }
    if (startKey) {
      return `Starts ${TaskScheduleDomain.formatScheduleShortDate(startKey)}`;
    }
    return `Due ${TaskScheduleDomain.formatScheduleShortDate(dueKey)}`;
  }

  public static formatUndatedBanner(count: number): string {
    if (count === 1) {
      return '1 task needs dates before it can appear on the timeline';
    }
    return `${count} tasks need dates before they can appear on the timeline`;
  }

  public static formatUndatedFieldSummary(task: TaskItem): string {
    const startKey = TaskScheduleDomain.isoToDateKey(task.startDate);
    const dueKey = TaskScheduleDomain.isoToDateKey(task.dueDate);
    if (!startKey && !dueKey) {
      return GANTT_TIMELINE_COPY.undatedNotSet;
    }
    return `Start: ${TaskScheduleDomain.formatScheduleShortDate(startKey)} · Due: ${TaskScheduleDomain.formatScheduleShortDate(dueKey)}`;
  }

  public static classifyTasks(
    tasks: readonly TaskItem[],
    now: Date = new Date()
  ): ClassifiedScheduleTasks {
    const datedTasks: GanttScheduledTask[] = [];
    const undatedTasks: TaskItem[] = [];

    for (const task of tasks) {
      const rawStartKey = TaskScheduleDomain.isoToDateKey(task.startDate);
      const rawDueKey = TaskScheduleDomain.isoToDateKey(task.dueDate);

      if (!rawStartKey && !rawDueKey) {
        undatedTasks.push(task);
        continue;
      }

      const startKey = rawStartKey ?? rawDueKey!;
      const endKey =
        rawDueKey && rawDueKey >= startKey ? rawDueKey : startKey;
      const isPartialDate = !rawStartKey || !rawDueKey;
      const dateKind: GanttDateKind =
        rawStartKey && rawDueKey
          ? 'range'
          : rawStartKey
            ? 'start_only'
            : 'due_only';

      datedTasks.push({
        task,
        startKey,
        endKey,
        rawStartKey,
        rawDueKey,
        isPartialDate,
        dateKind,
        tone: GanttTimelineDomain.getBarTone(task, now),
        dateRangeLabel: GanttTimelineDomain.formatTaskDateRange(
          task.startDate,
          task.dueDate
        ),
      });
    }

    return { datedTasks, undatedTasks };
  }

  public static computeInitialWindowStart(
    datedTasks: readonly GanttScheduledTask[],
    todayKey: string = GanttTimelineDomain.getLocalTodayKey()
  ): string {
    if (datedTasks.length === 0) {
      return GanttTimelineDomain.addDays(todayKey, -1);
    }

    let earliestStart = datedTasks[0].startKey;
    for (let i = 1; i < datedTasks.length; i += 1) {
      if (datedTasks[i].startKey < earliestStart) {
        earliestStart = datedTasks[i].startKey;
      }
    }

    return GanttTimelineDomain.addDays(earliestStart, -2);
  }

  public static shiftWindowStart(
    windowStartKey: string,
    scale: GanttScale,
    direction: -1 | 1
  ): string {
    const deltaDays = scale === 'weeks' ? 14 * direction : 7 * direction;
    return GanttTimelineDomain.addDays(windowStartKey, deltaDays);
  }

  public static buildTimelineColumns(
    windowStartKey: string,
    scale: GanttScale,
    columnCount: number,
    todayKey: string = GanttTimelineDomain.getLocalTodayKey()
  ): readonly GanttColumn[] {
    const columns: GanttColumn[] = [];
    const startIdx = GanttTimelineDomain.dateKeyToDayIndex(windowStartKey);
    const todayIdx = GanttTimelineDomain.dateKeyToDayIndex(todayKey);

    if (scale === 'days') {
      for (let i = 0; i < columnCount; i += 1) {
        const dayIdx = startIdx + i;
        const key = GanttTimelineDomain.dayIndexToDateKey(dayIdx);
        const [, monthNum, dayNum] = key.split('-').map(Number);
        const utcDate = new Date(dayIdx * MS_PER_DAY);
        const weekday = SHORT_WEEKDAYS[utcDate.getUTCDay()];
        const monthShort = SHORT_MONTHS[monthNum - 1];

        columns.push({
          key,
          endKey: key,
          label: String(dayNum),
          secondaryLabel: i === 0 || dayNum === 1 ? monthShort : weekday,
          ariaLabel: `${dayNum} ${monthShort}`,
          isToday: dayIdx === todayIdx,
        });
      }
      return columns;
    }

    // Weeks scale: 7 calendar days per column
    for (let i = 0; i < columnCount; i += 1) {
      const colStartIdx = startIdx + i * 7;
      const colEndIdx = colStartIdx + 6;
      const key = GanttTimelineDomain.dayIndexToDateKey(colStartIdx);
      const endKey = GanttTimelineDomain.dayIndexToDateKey(colEndIdx);
      const [, startMonth, startDay] = key.split('-').map(Number);
      const [, endMonth, endDay] = endKey.split('-').map(Number);

      const label =
        startMonth === endMonth
          ? `${startDay}–${endDay} ${SHORT_MONTHS[startMonth - 1]}`
          : `${startDay} ${SHORT_MONTHS[startMonth - 1]}–${endDay} ${SHORT_MONTHS[endMonth - 1]}`;

      columns.push({
        key,
        endKey,
        label,
        secondaryLabel: `W${i + 1}`,
        ariaLabel: `Week ${label}`,
        isToday: todayIdx >= colStartIdx && todayIdx <= colEndIdx,
      });
    }

    return columns;
  }

  public static formatWindowRangeLabel(columns: readonly GanttColumn[]): string {
    if (columns.length === 0) return '';
    const firstKey = columns[0].key;
    const lastKey = columns[columns.length - 1].endKey;
    return GanttTimelineDomain.formatTaskDateRange(firstKey, lastKey);
  }

  public static buildTimelineRows(
    datedTasks: readonly GanttScheduledTask[],
    dependencies: readonly ScheduleDependency[],
    windowStartKey: string,
    scale: GanttScale,
    columnCount: number
  ): readonly GanttTaskRow[] {
    const windowStartIdx = GanttTimelineDomain.dateKeyToDayIndex(windowStartKey);
    const totalDays = scale === 'weeks' ? columnCount * 7 : columnCount;
    const windowEndIdx = windowStartIdx + totalDays - 1;

    const datedTaskIds = new Set(datedTasks.map((d) => d.task.id));
    const prereqCountByTask = new Map<string, number>();
    const blocksCountByTask = new Map<string, number>();

    for (const dep of dependencies) {
      if (datedTaskIds.has(dep.blockedTaskId)) {
        prereqCountByTask.set(
          dep.blockedTaskId,
          (prereqCountByTask.get(dep.blockedTaskId) ?? 0) + 1
        );
      }
      if (datedTaskIds.has(dep.blockingTaskId)) {
        blocksCountByTask.set(
          dep.blockingTaskId,
          (blocksCountByTask.get(dep.blockingTaskId) ?? 0) + 1
        );
      }
    }

    return datedTasks.map((scheduled, rowIndex) => {
      const taskStartIdx = GanttTimelineDomain.dateKeyToDayIndex(
        scheduled.startKey
      );
      const taskEndIdx = GanttTimelineDomain.dateKeyToDayIndex(scheduled.endKey);

      const unclampedStartPct =
        ((taskStartIdx - windowStartIdx) / totalDays) * 100;
      const unclampedEndPct =
        ((taskEndIdx - windowStartIdx + 1) / totalDays) * 100;

      const isVisibleInWindow =
        taskEndIdx >= windowStartIdx && taskStartIdx <= windowEndIdx;

      const clippedLeft = taskStartIdx < windowStartIdx;
      const clippedRight = taskEndIdx > windowEndIdx;

      let barLeftPct = 0;
      let barWidthPct = 0;

      if (isVisibleInWindow) {
        const clampedStart = Math.max(taskStartIdx, windowStartIdx);
        const clampedEnd = Math.min(taskEndIdx, windowEndIdx);
        barLeftPct = ((clampedStart - windowStartIdx) / totalDays) * 100;
        barWidthPct = ((clampedEnd - clampedStart + 1) / totalDays) * 100;
      }

      return {
        rowIndex,
        scheduled,
        task: scheduled.task,
        isVisibleInWindow,
        barLeftPct,
        barWidthPct,
        unclampedStartPct,
        unclampedEndPct,
        clippedLeft,
        clippedRight,
        prerequisiteCount: prereqCountByTask.get(scheduled.task.id) ?? 0,
        blocksCount: blocksCountByTask.get(scheduled.task.id) ?? 0,
      };
    });
  }

  public static buildDependencyArrows(
    rows: readonly GanttTaskRow[],
    dependencies: readonly ScheduleDependency[]
  ): readonly GanttDependencyArrow[] {
    const rowByTaskId = new Map<string, GanttTaskRow>();
    for (const row of rows) {
      rowByTaskId.set(row.task.id, row);
    }

    const arrows: GanttDependencyArrow[] = [];

    for (const dep of dependencies) {
      const fromRow = rowByTaskId.get(dep.blockingTaskId);
      const toRow = rowByTaskId.get(dep.blockedTaskId);
      if (!fromRow || !toRow) continue;

      const rawFromX = fromRow.unclampedEndPct;
      const rawToX = toRow.unclampedStartPct;
      const spansVisibleWindow =
        Math.max(rawFromX, rawToX) >= 0 && Math.min(rawFromX, rawToX) <= 100;

      if (!spansVisibleWindow) continue;

      arrows.push({
        id: `${dep.blockingTaskId}->${dep.blockedTaskId}`,
        blockingTaskId: dep.blockingTaskId,
        blockedTaskId: dep.blockedTaskId,
        blockingReadableId: fromRow.task.readableId,
        blockedReadableId: toRow.task.readableId,
        fromRowIndex: fromRow.rowIndex,
        toRowIndex: toRow.rowIndex,
        fromXPct: clamp(rawFromX, 0, 100),
        toXPct: clamp(rawToX, 0, 100),
        label: `${fromRow.task.readableId} blocks ${toRow.task.readableId}`,
      });
    }

    return arrows;
  }

  public static getPrerequisitesForTask(
    taskId: string,
    allTasks: readonly TaskItem[],
    dependencies: readonly ScheduleDependency[]
  ): readonly GanttPrerequisite[] {
    const taskById = new Map(allTasks.map((t) => [t.id, t]));
    const result: GanttPrerequisite[] = [];

    for (const dep of dependencies) {
      if (dep.blockedTaskId !== taskId) continue;
      const blockingTask = taskById.get(dep.blockingTaskId);
      if (!blockingTask) continue;

      result.push({
        task: blockingTask,
        dateRangeLabel: GanttTimelineDomain.formatTaskDateRange(
          blockingTask.startDate,
          blockingTask.dueDate
        ),
        startFormatted: TaskScheduleDomain.formatScheduleShortDate(
          blockingTask.startDate
        ),
        dueFormatted: TaskScheduleDomain.formatScheduleShortDate(
          blockingTask.dueDate
        ),
      });
    }

    return result;
  }
}
