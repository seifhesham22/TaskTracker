import { ConfigurationError } from '../api/client';
import type { ForecastTaskNode, ProjectSummaryForecastNode } from '../api/forecast';
import { NetworkError } from '../api/graphql';
import { isValidDateKey } from './editTask';
import { dateKeyToIso, isoToDateKey, toDateKey } from './format';
import { formatScheduleDate } from './taskSchedule';

/**
 * US-28: the project's planned finish estimate, as the backend's `projectSummary.forecast`
 * calculates it (docs/api/forecast.md): the latest saved due date among the project's remaining
 * tasks. Everything here only reads and words the backend's answer. No date is calculated, moved,
 * guessed or taken from anywhere else, and the result is never called a delivery date.
 *
 * Dates are calendar days: the backend sends midnight UTC, so a date is read as its first 10
 * characters, never through the phone's time zone.
 */

// Wording from the designer's “Project finish forecast” handoff and the backend's “Showing it”.
export const FORECAST_TITLE = 'Project summary';
export const forecastSubtitle = (projectName: string) =>
  [projectName, 'Finish forecast'].filter(Boolean).join(' · ');
export const CALCULATING_FORECAST = 'Calculating the project forecast…';
export const PLANNED_FINISH_LABEL = 'Planned finish (from saved due dates)';
export const NOT_A_PROMISE = 'Latest saved due date of the remaining work · Not a delivery promise';
export const FINISH_IN_PAST = 'Overdue, needs replanning';
export const FINISH_IN_PAST_DETAIL =
  'This saved due date has already passed. It isn’t moved: update the task dates to replan.';
export const FINISH_TASK_DETAIL = 'Due on the planned finish';
export const ESTIMATE_INCOMPLETE = 'Estimate incomplete';
export const INCOMPLETE_HINT = 'Add due dates to these tasks to calculate a planned finish.';
export const MISSING_DUE_DATE = 'Missing due date';
export const NO_REMAINING_WORK = 'No remaining work';
export const NO_REMAINING_WORK_DETAIL =
  'Every task in this project is done or cancelled, or there are no tasks yet. There is no finish to plan.';
export const HOW_CALCULATED = 'How this is calculated';
export const FORECAST_EXPLANATION =
  'The planned finish is the latest saved due date among tasks that are still in the backlog, to do or in progress, ' +
  'on every board of the project. Tasks without due dates prevent a complete estimate. Dependency conflicts and ' +
  'overdue tasks are shown as warnings: they don’t change saved dates or the planned finish. It is an estimate ' +
  'from saved dates, not a delivery promise.';
export const OVERDUE_NOTE = 'Their saved due dates are kept: nothing is moved to today.';
export const CONFLICTS_NOTE = 'Warnings only: no date is moved, and the planned finish doesn’t change.';
export const REFRESH_FORECAST = 'Refresh forecast';
export const FORECAST_LOAD_FAILED = 'Couldn’t calculate the forecast. Try again in a moment.';
export const FORECAST_OFFLINE = 'Couldn’t calculate the forecast. Try again when you’re connected.';
export const FORECAST_REFRESH_FAILED = 'Couldn’t refresh. The last calculated result may be out of date.';
export const FORECAST_UPDATED = 'Forecast updated after saved task changes.';
export const FORECAST_REFRESHED = 'Forecast refreshed from saved tasks.';

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export const missingDueDateCountLabel = (count: number) =>
  `${plural(count, 'remaining task has', 'remaining tasks have')} no due date.`;
export const remainingTasksLabel = (count: number) => `Across ${plural(count, 'remaining task', 'remaining tasks')} of the whole project.`;
export const overdueHeading = (count: number) => plural(count, 'overdue task', 'overdue tasks');
export const conflictsHeading = (count: number) => plural(count, 'dependency conflict', 'dependency conflicts');
export const taskLabel = (task: Pick<ForecastTask, 'readableId' | 'title'>) => `${task.readableId} · ${task.title}`;
export const dueLabel = (day: string | null) => `Due ${formatScheduleDate(day)}`;
/** “TES-4 overlaps TES-2 by 3 days.”, the backend's own example; `overlapDays` as returned. */
export const conflictLabel = (conflict: DependencyConflict) =>
  `${conflict.blockedTask.readableId} overlaps ${conflict.blockingTask.readableId} by ${plural(conflict.overlapDays, 'day', 'days')}.`;
export const conflictDetail = (conflict: DependencyConflict) =>
  `${conflict.blockedTask.readableId} starts ${formatScheduleDate(conflict.blockedTask.startDate)} · ` +
  `${conflict.blockingTask.readableId} is due ${formatScheduleDate(conflict.blockingTask.dueDate)}`;

export type ForecastStatus = 'CALCULATED' | 'INCOMPLETE' | 'NO_REMAINING_WORK';
export type ForecastWarning = 'PLANNED_FINISH_IN_PAST' | 'OVERDUE_TASKS' | 'DEPENDENCY_CONFLICTS';
const STATUSES: readonly string[] = ['CALCULATED', 'INCOMPLETE', 'NO_REMAINING_WORK'];
const WARNINGS: readonly string[] = ['PLANNED_FINISH_IN_PAST', 'OVERDUE_TASKS', 'DEPENDENCY_CONFLICTS'];

export interface ForecastTask {
  id: string;
  readableId: string;
  title: string;
  boardId: string;
}

export interface DependencyConflict {
  /** Must be done first. */
  blockingTask: ForecastTask & { dueDate: string | null };
  /** Planned to start on or before the blocking task's due day. */
  blockedTask: ForecastTask & { startDate: string | null };
  overlapDays: number;
}

export interface ProjectForecast {
  projectId: string;
  status: ForecastStatus;
  /** The saved day (`YYYY-MM-DD`); only with CALCULATED. */
  plannedFinishDate: string | null;
  finishTask: ForecastTask | null;
  remainingTaskCount: number;
  /** The backend's codes it sent, in its order; codes this app doesn't know are left out. */
  warnings: ForecastWarning[];
  missingDueDateCount: number;
  missingDueDateTasks: ForecastTask[];
  overdueCount: number;
  overdueTasks: (ForecastTask & { dueDate: string | null })[];
  dependencyConflicts: DependencyConflict[];
}

/** The backend's answer could not be shown as it is: shown as a failure, never as a forecast. */
export class UnusableForecastError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnusableForecastError';
  }
}

function dayKeyOf(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const key = isoToDateKey(iso);
  return isValidDateKey(key) ? key : null;
}

const toTask = (node: ForecastTaskNode): ForecastTask => ({
  id: node.id,
  readableId: node.readableId,
  title: node.title,
  boardId: node.boardId,
});

/** The backend's answer as the screen uses it: every value and list as sent, in its order. */
export function toProjectForecast(node: ProjectSummaryForecastNode): ProjectForecast {
  const f = node.forecast;
  if (!STATUSES.includes(f.status)) throw new UnusableForecastError(`Unknown forecast status ${f.status}`);
  const status = f.status as ForecastStatus;
  const plannedFinishDate = dayKeyOf(f.plannedFinishDate);
  // A calculated estimate without its day can't be shown, and no other day may stand in for it.
  if (status === 'CALCULATED' && !plannedFinishDate) throw new UnusableForecastError('Calculated forecast without a date');
  return {
    projectId: node.projectId,
    status,
    // Only a calculated estimate has a date and a finish task; never shown for the other states.
    plannedFinishDate: status === 'CALCULATED' ? plannedFinishDate : null,
    finishTask: status === 'CALCULATED' && f.finishTask ? toTask(f.finishTask) : null,
    remainingTaskCount: f.remainingTaskCount,
    warnings: f.warnings.filter((w): w is ForecastWarning => WARNINGS.includes(w)),
    missingDueDateCount: f.missingDueDateCount,
    missingDueDateTasks: f.missingDueDateTasks.map(toTask),
    overdueCount: f.overdueCount,
    overdueTasks: f.overdueTasks.map((t) => ({ ...toTask(t), dueDate: dayKeyOf(t.dueDate) })),
    dependencyConflicts: f.dependencyConflicts.map((c) => ({
      blockingTask: { ...toTask(c.blockingTask), dueDate: dayKeyOf(c.blockingTask.dueDate) },
      blockedTask: { ...toTask(c.blockedTask), startDate: dayKeyOf(c.blockedTask.startDate) },
      overlapDays: c.overlapDays,
    })),
  };
}

export const hasWarning = (forecast: ProjectForecast, warning: ForecastWarning) => forecast.warnings.includes(warning);

export const sameForecast = (a: ProjectForecast, b: ProjectForecast) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The backend's `today`: the phone's own calendar day, as midnight UTC of that day
 * (`2026-12-07T00:00:00Z`). Built from the local date's parts, never with `toISOString()` on a
 * local midnight, which would shift the day east of UTC.
 */
export const forecastToday = (now: Date = new Date()) => dateKeyToIso(toDateKey(now));

/** Milliseconds until the phone's next calendar day begins (plus a second), to ask again then. */
export function msUntilNextLocalDay(now: Date = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next.getTime() - now.getTime() + 1000;
}

/** “Last calculated: Today, 10:42”: when this answer arrived (the backend calculates on each request). */
export function lastCalculatedLabel(at: Date, now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const time = `${pad(at.getHours())}:${pad(at.getMinutes())}`;
  const day = toDateKey(at) === toDateKey(now) ? 'Today' : formatScheduleDate(toDateKey(at));
  return `Last calculated: ${day}, ${time}`;
}

export function forecastErrorMessage(error: unknown): string {
  if (error instanceof ConfigurationError) return error.message;
  if (error instanceof NetworkError) return FORECAST_OFFLINE;
  return FORECAST_LOAD_FAILED;
}
