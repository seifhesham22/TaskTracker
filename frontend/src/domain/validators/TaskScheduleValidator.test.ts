import { describe, expect, it } from 'vitest';
import { ColumnCategory } from '../models';
import { TASK_SCHEDULE_COPY, TaskScheduleDomain } from '../taskSchedule';
import { TaskScheduleValidator } from './TaskScheduleValidator';

describe('TaskScheduleValidator & TaskScheduleDomain', () => {
  const validator = new TaskScheduleValidator();

  it('rejects dueDate earlier than startDate and accepts equal or later dates', () => {
    const invalid = validator.validate({
      startDate: '2026-12-07',
      dueDate: '2026-12-06',
    });
    expect(invalid.isValid).toBe(false);
    expect(invalid.errors.dueDate).toBe(TASK_SCHEDULE_COPY.dueBeforeStart);

    const sameDay = validator.validate({
      startDate: '2026-12-07',
      dueDate: '2026-12-07',
    });
    expect(sameDay.isValid).toBe(true);

    const validRange = validator.validate({
      startDate: '2026-12-07',
      dueDate: '2026-12-11',
    });
    expect(validRange.isValid).toBe(true);
  });

  it('rejects impossible calendar dates like Feb 30', () => {
    expect(TaskScheduleDomain.isValidDateKey('2026-02-30')).toBe(false);
    expect(TaskScheduleDomain.isValidDateKey('2026-12-07')).toBe(true);
  });

  it('formats UTC calendar days consistently regardless of timezone', () => {
    expect(TaskScheduleDomain.isoToDateKey('2026-12-07T00:00:00Z')).toBe('2026-12-07');
    expect(TaskScheduleDomain.dateKeyToIso('2026-12-07')).toBe('2026-12-07T00:00:00Z');
    expect(TaskScheduleDomain.formatScheduleShortDate('2026-12-07T00:00:00Z')).toBe('7 Dec 2026');
    expect(TaskScheduleDomain.formatScheduleShortDate(null)).toBe('Not set');
    expect(TaskScheduleDomain.formatCalendarSelectedDate('2026-12-07')).toBe(
      'Selected: Monday, 7 December 2026'
    );
    expect(TaskScheduleDomain.formatUseDateLabel('2026-12-07')).toBe('Use 7 December');
  });

  it('builds a Monday-first 7-column calendar grid with accurate December 2026 alignment', () => {
    // Dec 1, 2026 is a Tuesday (1 leading empty cell for Monday)
    const grid = TaskScheduleDomain.buildMonthCalendarGrid(2026, 11);
    expect(grid.length % 7).toBe(0);
    expect(grid[0]).toBeNull();
    expect(grid[1]?.dayNumber).toBe(1);
    expect(grid[1]?.dateKey).toBe('2026-12-01');
    // Dec 7, 2026 is Monday of week 2 (index 7)
    expect(grid[7]?.dayNumber).toBe(7);
    expect(grid[7]?.ariaLabel).toBe('Monday, 7 December 2026');
  });

  it('submits only changed dates in buildScheduleUpdateInput', () => {
    expect(
      TaskScheduleDomain.buildScheduleUpdateInput(
        'task-1',
        { startDate: '2026-12-07', dueDate: '2026-12-11' },
        { startDate: '2026-12-07', dueDate: '2026-12-11' }
      )
    ).toBeNull();

    expect(
      TaskScheduleDomain.buildScheduleUpdateInput(
        'task-1',
        { startDate: '2026-12-07', dueDate: '2026-12-11' },
        { startDate: null, dueDate: '2026-12-11' }
      )
    ).toEqual({
      taskId: 'task-1',
      startDate: null,
    });
  });

  it('evaluates overdue status using user local calendar date and excludes Done', () => {
    const localNoonDec10 = new Date(2026, 11, 10, 12, 0, 0);
    expect(
      TaskScheduleDomain.isTaskOverdue('2026-12-09T00:00:00Z', ColumnCategory.ToDo, localNoonDec10)
    ).toBe(true);
    expect(
      TaskScheduleDomain.isTaskOverdue('2026-12-10T00:00:00Z', ColumnCategory.ToDo, localNoonDec10)
    ).toBe(false);
    expect(
      TaskScheduleDomain.isTaskOverdue('2026-12-09T00:00:00Z', ColumnCategory.Done, localNoonDec10)
    ).toBe(false);
  });
});
