import { ConfigurationError } from '../api/client';
import { GraphQLResponseError, NOT_AUTHENTICATED, NetworkError, hasErrorCode } from '../api/graphql';
import { SESSION_EXPIRED } from './authErrors';
import { DUE_BEFORE_START, INVALID_DATE, isValidDateKey } from './editTask';
import { dateKeyToIso, isoToDateKey } from './format';
import type { Task, UpdateTaskChanges } from './models';

/**
 * US-19: a task's planned start date and due date, edited on their own screen. Both are calendar
 * days (backend/docs/api/task-dates.md): kept here as day keys (`YYYY-MM-DD`), read from the API
 * with the first 10 characters, and sent as midnight UTC of that day.
 */

// Wording from the designer's “Task schedule” handoff.
export const SCHEDULE_HINT = 'Choose dates or clear them. Both dates are optional.';
export const DATES_WILL_BE_REMOVED = 'Dates will be removed when you save. This does not delete the task.';
export const SCHEDULE_SAVED = 'Schedule saved. Dates updated on the task and timeline.';
export const DATES_CLEARED = 'Dates cleared. This task is now listed as undated.';
export const SCHEDULE_SAVE_FAILED = 'Couldn’t save the schedule. Your dates are kept.';
export const DISCARD_SCHEDULE = 'Discard your date changes? Your saved schedule will stay the same.';
export const SCHEDULE_READER_VIEW = 'Reader view · You can view this task. Ask an Owner or Writer to make changes.';
export const NOT_SET = 'Not set';

export interface ScheduleValues {
  startDate: string | null;
  dueDate: string | null;
}

export type ScheduleErrors = { startDate?: string; dueDate?: string; form?: string };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** “7 Dec 2026”, from the day key itself: no Date, so no time zone can move the day. */
export function formatScheduleDate(dateKey: string | null): string {
  if (!dateKey || !isValidDateKey(dateKey)) return NOT_SET;
  const [y, m, d] = dateKey.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** The saved days, from the API's midnight-UTC values (first 10 characters, never local time). */
export function scheduleFromTask(task: Pick<Task, 'startDate' | 'dueDate'>): ScheduleValues {
  return {
    startDate: task.startDate ? isoToDateKey(task.startDate) : null,
    dueDate: task.dueDate ? isoToDateKey(task.dueDate) : null,
  };
}

/**
 * The backend's rule: the due day can't be before the start day; the same day is fine, and either
 * date may be missing. The draft always holds both days, so changing one is checked against the
 * other one as saved.
 */
export function validateSchedule(values: ScheduleValues): ScheduleErrors {
  const errors: ScheduleErrors = {};
  if (values.startDate && !isValidDateKey(values.startDate)) errors.startDate = INVALID_DATE;
  if (values.dueDate && !isValidDateKey(values.dueDate)) errors.dueDate = INVALID_DATE;
  if (!errors.startDate && !errors.dueDate && values.startDate && values.dueDate && values.dueDate < values.startDate) {
    errors.dueDate = DUE_BEFORE_START;
  }
  return errors;
}

/**
 * What `updateTask` gets: only the dates that changed. A date left out keeps its saved value; a
 * cleared one is sent as `null`, which the backend clears.
 */
export function scheduleChanges(saved: ScheduleValues, values: ScheduleValues): UpdateTaskChanges {
  const changes: UpdateTaskChanges = {};
  if (values.startDate !== saved.startDate) changes.startDate = values.startDate ? dateKeyToIso(values.startDate) : null;
  if (values.dueDate !== saved.dueDate) changes.dueDate = values.dueDate ? dateKeyToIso(values.dueDate) : null;
  return changes;
}

export const sameSchedule = (a: ScheduleValues, b: ScheduleValues) =>
  a.startDate === b.startDate && a.dueDate === b.dueDate;

/** A saved date the draft removes: the design's note that saving removes it. */
export const clearsSavedDate = (saved: ScheduleValues, values: ScheduleValues) =>
  (!!saved.startDate && !values.startDate) || (!!saved.dueDate && !values.dueDate);

/**
 * What a failed save means. Nothing was saved in any of these, except possibly `unknown`:
 * - `invalid`: the backend refused the days (BAD_USER_INPUT); the errors say which.
 * - `denied`: the role doesn't allow it (AUTH_NOT_AUTHORIZED): read the task again (Reader view).
 * - `notFound`: the task or the membership is gone (NOT_FOUND): the shared access check.
 * - `unknown`: no answer, or an unusable one: the backend may have saved it, so read the task
 *   before saying it failed or sending it again.
 * - `failed`: a definite failure (e.g. the app's own setup).
 */
export type ScheduleFailure =
  | { kind: 'invalid'; errors: ScheduleErrors }
  | { kind: 'denied' }
  | { kind: 'notFound' }
  | { kind: 'unknown' }
  | { kind: 'failed'; message: string };

const DATES_OUT_OF_ORDER = /^The due date cannot be before the start date\.$/;

export function toScheduleFailure(error: unknown): ScheduleFailure {
  if (error instanceof ConfigurationError) return { kind: 'failed', message: error.message };
  // The app is already signing the user out; nothing was saved.
  if (hasErrorCode(error, NOT_AUTHENTICATED)) return { kind: 'failed', message: SESSION_EXPIRED };
  if (error instanceof NetworkError) return { kind: 'unknown' };
  if (hasErrorCode(error, 'NOT_FOUND')) return { kind: 'notFound' };
  if (hasErrorCode(error, 'AUTH_NOT_AUTHORIZED')) return { kind: 'denied' };
  if (error instanceof GraphQLResponseError) {
    const refusal = error.errors.find((e) => e.extensions?.code === 'BAD_USER_INPUT');
    if (refusal) {
      return DATES_OUT_OF_ORDER.test(refusal.message ?? '')
        ? { kind: 'invalid', errors: { dueDate: DUE_BEFORE_START } }
        : { kind: 'invalid', errors: { form: refusal.message || SCHEDULE_SAVE_FAILED } };
    }
    // An answer without a usable result (HTTP 5xx, an unexpected code): it may still have saved.
    return { kind: 'unknown' };
  }
  return { kind: 'unknown' };
}
