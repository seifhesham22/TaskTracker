import { ColumnCategory, type UpdateTaskInput } from './models';

export interface TaskScheduleDraft {
  readonly startDate: string | null;
  readonly dueDate: string | null;
}

export interface CalendarDayCell {
  readonly dateKey: string;
  readonly dayNumber: number;
  readonly ariaLabel: string;
}

export const TASK_SCHEDULE_COPY = {
  title: 'Task schedule',
  chooseStartTitle: 'Choose start date',
  chooseDueTitle: 'Choose due date',
  startLabel: 'Planned start date',
  dueLabel: 'Due date',
  notSet: 'Not set',
  helperText: 'Choose dates or clear them. Both dates are optional.',
  saveChanges: 'Save changes',
  saving: 'Saving…',
  cancel: 'Cancel',
  clearDates: 'Clear dates',
  clearDate: 'Clear date',
  backToTask: 'Back to task',
  dueBeforeStart: 'Due date must be on or after the start date.',
  invalidDate: 'Enter a valid date.',
  savedBanner: '✓ Schedule saved. Dates updated on the task and timeline.',
  clearedSavedBanner: '✓ Dates cleared. This task is now listed as undated.',
  draftClearedBanner:
    'Dates will be removed when you save. This does not delete the task.',
  saveFailed: 'Couldn’t save the schedule. Your dates are kept.',
  readOnlyNotice:
    'Read-only access. Only Writers and Owners can edit the task schedule.',
} as const;

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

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

const FULL_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const FULL_WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export const CALENDAR_WEEKDAY_HEADERS = [
  'Mo',
  'Tu',
  'We',
  'Th',
  'Fr',
  'Sa',
  'Su',
] as const;

export class TaskScheduleDomain {
  public static isValidDateKey(key: string): boolean {
    if (!DATE_KEY_PATTERN.test(key)) return false;
    const [y, m, d] = key.split('-').map(Number);
    const utcDate = new Date(Date.UTC(y, m - 1, d));
    return (
      utcDate.getUTCFullYear() === y &&
      utcDate.getUTCMonth() === m - 1 &&
      utcDate.getUTCDate() === d
    );
  }

  /**
   * Extracts the YYYY-MM-DD calendar day from an ISO-8601 timestamp using only UTC day semantics.
   */
  public static isoToDateKey(dateStr?: string | null): string | null {
    if (!dateStr) return null;
    const prefix = dateStr.slice(0, 10);
    if (TaskScheduleDomain.isValidDateKey(prefix)) {
      return prefix;
    }
    const parsed = new Date(dateStr);
    if (isNaN(parsed.getTime())) return null;
    const year = parsed.getUTCFullYear();
    const month = String(parsed.getUTCMonth() + 1).padStart(2, '0');
    const day = String(parsed.getUTCDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  /**
   * Formats a YYYY-MM-DD calendar day into UTC midnight ISO-8601 expected by the API.
   */
  public static dateKeyToIso(key?: string | null): string | null {
    if (!key || !TaskScheduleDomain.isValidDateKey(key)) return null;
    return `${key}T00:00:00Z`;
  }

  /**
   * Formats a calendar day key or ISO date as "7 Dec 2026" or "Not set".
   */
  public static formatScheduleShortDate(keyOrIso?: string | null): string {
    const key = TaskScheduleDomain.isoToDateKey(keyOrIso);
    if (!key) return TASK_SCHEDULE_COPY.notSet;
    const [y, m, d] = key.split('-').map(Number);
    return `${d} ${SHORT_MONTHS[m - 1]} ${y}`;
  }

  public static formatMonthYearHeading(year: number, monthIndex: number): string {
    return `${FULL_MONTHS[monthIndex]} ${year}`;
  }

  public static formatCalendarSelectedDate(key?: string | null): string {
    const validKey = TaskScheduleDomain.isoToDateKey(key);
    if (!validKey) return 'No date selected';
    const [y, m, d] = validKey.split('-').map(Number);
    const utcDate = new Date(Date.UTC(y, m - 1, d));
    const weekday = FULL_WEEKDAYS[utcDate.getUTCDay()];
    return `Selected: ${weekday}, ${d} ${FULL_MONTHS[m - 1]} ${y}`;
  }

  public static formatUseDateLabel(key?: string | null): string {
    const validKey = TaskScheduleDomain.isoToDateKey(key);
    if (!validKey) return TASK_SCHEDULE_COPY.clearDate;
    const [, m, d] = validKey.split('-').map(Number);
    return `Use ${d} ${FULL_MONTHS[m - 1]}`;
  }

  /**
   * Builds a Monday-first 7-column calendar grid for the given UTC year and 0-based month index.
   */
  public static buildMonthCalendarGrid(
    year: number,
    monthIndex: number
  ): readonly (CalendarDayCell | null)[] {
    const firstOfMonth = new Date(Date.UTC(year, monthIndex, 1));
    const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
    // Monday = 0 .. Sunday = 6
    const leadingEmpty = (firstOfMonth.getUTCDay() + 6) % 7;

    const cells: (CalendarDayCell | null)[] = Array(leadingEmpty).fill(null);

    for (let day = 1; day <= daysInMonth; day += 1) {
      const monthStr = String(monthIndex + 1).padStart(2, '0');
      const dayStr = String(day).padStart(2, '0');
      const dateKey = `${year}-${monthStr}-${dayStr}`;
      const utcDate = new Date(Date.UTC(year, monthIndex, day));
      const weekday = FULL_WEEKDAYS[utcDate.getUTCDay()];
      cells.push({
        dateKey,
        dayNumber: day,
        ariaLabel: `${weekday}, ${day} ${FULL_MONTHS[monthIndex]} ${year}`,
      });
    }

    while (cells.length % 7 !== 0) {
      cells.push(null);
    }

    return cells;
  }

  /**
   * Builds an updateTask payload containing only dates that actually changed from the saved task.
   */
  public static buildScheduleUpdateInput(
    taskId: string,
    saved: TaskScheduleDraft,
    draft: TaskScheduleDraft
  ): UpdateTaskInput | null {
    const startChanged = draft.startDate !== saved.startDate;
    const dueChanged = draft.dueDate !== saved.dueDate;

    if (!startChanged && !dueChanged) {
      return null;
    }

    return {
      taskId,
      ...(startChanged
        ? {
            startDate: draft.startDate
              ? TaskScheduleDomain.dateKeyToIso(draft.startDate)
              : null,
          }
        : {}),
      ...(dueChanged
        ? {
            dueDate: draft.dueDate
              ? TaskScheduleDomain.dateKeyToIso(draft.dueDate)
              : null,
          }
        : {}),
    };
  }

  /**
   * Overdue rule per task-dates.md: "today" is the user's local calendar date.
   */
  public static isTaskOverdue(
    dueDateIso?: string | null,
    status?: ColumnCategory,
    now: Date = new Date()
  ): boolean {
    if (!dueDateIso || status === ColumnCategory.Done) {
      return false;
    }
    const dueKey = TaskScheduleDomain.isoToDateKey(dueDateIso);
    if (!dueKey) return false;

    const todayLocal = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    return dueKey < todayLocal;
  }
}
