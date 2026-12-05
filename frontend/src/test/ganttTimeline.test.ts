import { describe, expect, it } from 'vitest';
import { GanttTimelineDomain } from '../domain/ganttTimeline';
import { ColumnCategory, type ScheduleDependency, type TaskItem } from '../domain/models';

function makeTask(overrides: Partial<TaskItem> & { id: string; readableId: string; title: string }): TaskItem {
  return {
    number: 1,
    boardId: 'board-1',
    status: ColumnCategory.ToDo,
    columnId: 'col-1',
    position: 'a0',
    assignees: [],
    assigneeIds: [],
    ...overrides,
  };
}

describe('GanttTimelineDomain', () => {
  it('handles UTC calendar day math across month and year boundaries without local TZ drift', () => {
    expect(GanttTimelineDomain.addDays('2026-12-28', 7)).toBe('2027-01-04');
    expect(GanttTimelineDomain.addDays('2026-12-05', -2)).toBe('2026-12-03');
  });

  it('classifies full ranges, partial dates (start-only / due-only), and undated tasks', () => {
    const tasks: TaskItem[] = [
      makeTask({
        id: 't-1',
        readableId: 'WEB-1',
        title: 'API contract',
        status: ColumnCategory.InProgress,
        startDate: '2026-12-07T00:00:00Z',
        dueDate: '2026-12-10T00:00:00Z',
      }),
      makeTask({
        id: 't-2',
        readableId: 'WEB-2',
        title: 'Start only milestone',
        startDate: '2026-12-11T00:00:00Z',
        dueDate: null,
      }),
      makeTask({
        id: 't-3',
        readableId: 'WEB-3',
        title: 'Due only milestone',
        startDate: null,
        dueDate: '2026-12-14T00:00:00Z',
      }),
      makeTask({
        id: 't-4',
        readableId: 'WEB-4',
        title: 'Polish copy',
        startDate: null,
        dueDate: null,
      }),
    ];

    const classified = GanttTimelineDomain.classifyTasks(
      tasks,
      new Date('2026-12-05T12:00:00Z')
    );

    expect(classified.datedTasks).toHaveLength(3);
    expect(classified.undatedTasks.map((t) => t.id)).toEqual(['t-4']);

    expect(classified.datedTasks[0].dateKind).toBe('range');
    expect(classified.datedTasks[0].isPartialDate).toBe(false);
    expect(classified.datedTasks[0].dateRangeLabel).toBe('7–10 Dec 2026');

    expect(classified.datedTasks[1].dateKind).toBe('start_only');
    expect(classified.datedTasks[1].isPartialDate).toBe(true);
    expect(classified.datedTasks[1].startKey).toBe('2026-12-11');
    expect(classified.datedTasks[1].endKey).toBe('2026-12-11');

    expect(classified.datedTasks[2].dateKind).toBe('due_only');
    expect(classified.datedTasks[2].isPartialDate).toBe(true);
    expect(classified.datedTasks[2].startKey).toBe('2026-12-14');
    expect(classified.datedTasks[2].endKey).toBe('2026-12-14');
  });

  it('builds 14-day desktop columns, clamps partially off-window bars, and maps dependency arrows', () => {
    const tasks: TaskItem[] = [
      makeTask({
        id: 't-1',
        readableId: 'WEB-1',
        title: 'API contract',
        startDate: '2026-12-02T00:00:00Z', // starts before Dec 5 window
        dueDate: '2026-12-08T00:00:00Z',
      }),
      makeTask({
        id: 't-2',
        readableId: 'WEB-2',
        title: 'Auth flow',
        startDate: '2026-12-09T00:00:00Z',
        dueDate: '2026-12-14T00:00:00Z',
      }),
      makeTask({
        id: 't-3',
        readableId: 'WEB-3',
        title: 'Undated',
        startDate: null,
        dueDate: null,
      }),
    ];

    const deps: ScheduleDependency[] = [
      { blockingTaskId: 't-1', blockedTaskId: 't-2' },
      { blockingTaskId: 't-2', blockedTaskId: 't-3' }, // t-3 is undated so omitted from arrows
    ];

    const classified = GanttTimelineDomain.classifyTasks(tasks);
    const columns = GanttTimelineDomain.buildTimelineColumns(
      '2026-12-05',
      'days',
      14,
      '2026-12-05'
    );
    expect(columns).toHaveLength(14);
    expect(columns[0].isToday).toBe(true);
    expect(GanttTimelineDomain.formatWindowRangeLabel(columns)).toBe(
      '5–18 Dec 2026'
    );

    const rows = GanttTimelineDomain.buildTimelineRows(
      classified.datedTasks,
      deps,
      '2026-12-05',
      'days',
      14
    );
    expect(rows[0].clippedLeft).toBe(true);
    expect(rows[0].clippedRight).toBe(false);
    expect(rows[0].barLeftPct).toBeCloseTo(0, 4);
    // Dec 5, 6, 7, 8 = 4 days out of 14
    expect(rows[0].barWidthPct).toBeCloseTo((4 / 14) * 100, 4);

    // Dec 9..14 => start offset 4 days, length 6 days
    expect(rows[1].clippedLeft).toBe(false);
    expect(rows[1].barLeftPct).toBeCloseTo((4 / 14) * 100, 4);
    expect(rows[1].barWidthPct).toBeCloseTo((6 / 14) * 100, 4);
    expect(rows[1].prerequisiteCount).toBe(1);

    const arrows = GanttTimelineDomain.buildDependencyArrows(rows, deps);
    expect(arrows).toHaveLength(1);
    expect(arrows[0].fromRowIndex).toBe(0);
    expect(arrows[0].toRowIndex).toBe(1);
    expect(arrows[0].fromXPct).toBeCloseTo((4 / 14) * 100, 4);
    expect(arrows[0].toXPct).toBeCloseTo((4 / 14) * 100, 4);
    expect(arrows[0].label).toBe('WEB-1 blocks WEB-2');
  });

  it('builds weekly scale columns and shifts windows cleanly', () => {
    const columns = GanttTimelineDomain.buildTimelineColumns(
      '2026-12-05',
      'weeks',
      6,
      '2026-12-07'
    );
    expect(columns).toHaveLength(6);
    expect(columns[0].secondaryLabel).toBe('W1');
    expect(columns[0].isToday).toBe(true);
    expect(GanttTimelineDomain.shiftWindowStart('2026-12-05', 'weeks', 1)).toBe(
      '2026-12-19'
    );
    expect(GanttTimelineDomain.shiftWindowStart('2026-12-05', 'days', 1)).toBe(
      '2026-12-12'
    );
  });

  it('resolves prerequisites for drill-down view', () => {
    const t1 = makeTask({
      id: 't-1',
      readableId: 'WEB-1',
      title: 'Design API contract',
      startDate: '2026-12-07T00:00:00Z',
      dueDate: '2026-12-10T00:00:00Z',
    });
    const t2 = makeTask({
      id: 't-2',
      readableId: 'WEB-2',
      title: 'Implement auth flow',
      startDate: '2026-12-11T00:00:00Z',
      dueDate: '2026-12-15T00:00:00Z',
    });

    const prereqs = GanttTimelineDomain.getPrerequisitesForTask(
      't-2',
      [t1, t2],
      [{ blockingTaskId: 't-1', blockedTaskId: 't-2' }]
    );

    expect(prereqs).toHaveLength(1);
    expect(prereqs[0].task.id).toBe('t-1');
    expect(prereqs[0].dateRangeLabel).toBe('7–10 Dec 2026');
  });
});
