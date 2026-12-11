import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../api';
import { routes } from '../app/routes';
import { ActiveProjectStorage } from '../context/activeProjectContextDef';
import { ColumnCategory, type ProjectScheduleData } from '../domain/models';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return { router, ...render(<RouterProvider router={router} />) };
}

describe('[US-21] Gantt Timeline Flow', () => {
  const originalInnerWidth = window.innerWidth;

  const mockUser = {
    id: 'u-1',
    userName: 'mina@example.com',
    email: 'mina@example.com',
  };

  const mockProject = {
    id: 'proj-1',
    key: 'WEB',
    name: 'Website redesign',
    role: 'Owner',
    boards: [{ id: 'board-1', name: 'Delivery Board', category: 'K' }],
  };

  const initialSchedule: ProjectScheduleData = {
    projectId: 'proj-1',
    tasks: [
      {
        id: 't-1',
        readableId: 'WEB-1',
        number: 1,
        title: 'Design API contract',
        status: ColumnCategory.InProgress,
        columnId: 'col-1',
        position: 'a0',
        startDate: '2026-12-07T00:00:00Z',
        dueDate: '2026-12-10T00:00:00Z',
        boardId: 'board-1',
        parentTaskId: null,
        assignees: [],
        assigneeIds: [],
      },
      {
        id: 't-2',
        readableId: 'WEB-2',
        number: 2,
        title: 'Implement auth flow',
        status: ColumnCategory.ToDo,
        columnId: 'col-1',
        position: 'a1',
        startDate: '2026-12-11T00:00:00Z',
        dueDate: '2026-12-15T00:00:00Z',
        boardId: 'board-1',
        parentTaskId: null,
        assignees: [],
        assigneeIds: [],
      },
      {
        id: 't-3',
        readableId: 'WEB-3',
        number: 3,
        title: 'Polish empty states',
        status: ColumnCategory.Backlog,
        columnId: 'col-1',
        position: 'a2',
        startDate: null,
        dueDate: null,
        boardId: 'board-1',
        parentTaskId: null,
        assignees: [],
        assigneeIds: [],
      },
    ],
    dependencies: [{ blockingTaskId: 't-1', blockedTaskId: 't-2' }],
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    ActiveProjectStorage.clear();
    Object.defineProperty(window, 'innerWidth', {
      writable: true,
      configurable: true,
      value: 1280,
    });
    vi.spyOn(api.auth, 'me').mockResolvedValue(mockUser);
    vi.spyOn(api.auth, 'getProjects').mockResolvedValue([mockProject]);
  });

  afterEach(() => {
    Object.defineProperty(window, 'innerWidth', {
      writable: true,
      configurable: true,
      value: originalInnerWidth,
    });
  });

  it('shows State 06 loading state while fetching schedule', async () => {
    let resolveSchedule!: (val: ProjectScheduleData) => void;
    vi.spyOn(api.board, 'getSchedule').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSchedule = resolve;
        })
    );

    renderAt('/projects/proj-1/timeline');

    expect(await screen.findByTestId('gantt-loading-state')).toBeInTheDocument();
    expect(
      screen.getByText('Loading saved dates and dependencies…')
    ).toBeInTheDocument();

    resolveSchedule(initialSchedule);
    expect(await screen.findByTestId('gantt-timeline-grid')).toBeInTheDocument();
  });

  it('renders desktop timeline with labeled bars, finish-to-start SVG arrows, range navigation, and scale toggle', async () => {
    vi.spyOn(api.board, 'getSchedule').mockResolvedValue(initialSchedule);

    renderAt('/projects/proj-1/timeline');

    expect(await screen.findByTestId('gantt-timeline-grid')).toBeInTheDocument();
    expect(screen.getByTestId('gantt-range-subtitle')).toHaveTextContent(
      'Website redesign · 5–18 Dec 2026'
    );
    expect(
      screen.getByText(
        'Bars = saved planned dates · Arrows = finish-to-start dependencies'
      )
    ).toBeInTheDocument();

    expect(screen.getByTestId('gantt-task-row-t-1')).toBeInTheDocument();
    expect(screen.getByTestId('gantt-task-row-t-2')).toBeInTheDocument();
    expect(screen.getByTestId('gantt-bar-t-1')).toBeInTheDocument();
    expect(screen.getByTestId('gantt-bar-t-2')).toBeInTheDocument();
    expect(screen.getByTestId('gantt-arrow-t-1-t-2')).toBeInTheDocument();

    // Navigate forward one week
    fireEvent.click(screen.getByTestId('gantt-next-week-btn'));
    expect(screen.getByTestId('gantt-range-subtitle')).toHaveTextContent(
      'Website redesign · 12–25 Dec 2026'
    );

    // Navigate back one week
    fireEvent.click(screen.getByTestId('gantt-prev-week-btn'));
    expect(screen.getByTestId('gantt-range-subtitle')).toHaveTextContent(
      'Website redesign · 5–18 Dec 2026'
    );

    // Switch scale to Weeks
    fireEvent.change(screen.getByTestId('gantt-scale-select'), {
      target: { value: 'weeks' },
    });
    expect(screen.getByText('W1')).toBeInTheDocument();
    expect(screen.getByText('W6')).toBeInTheDocument();
  });

  it('adapts cleanly for narrow/mobile viewports (390px) with 7-day range and swipe guidance', async () => {
    Object.defineProperty(window, 'innerWidth', {
      writable: true,
      configurable: true,
      value: 390,
    });
    vi.spyOn(api.board, 'getSchedule').mockResolvedValue(initialSchedule);

    renderAt('/projects/proj-1/timeline');

    expect(await screen.findByTestId('gantt-timeline-grid')).toBeInTheDocument();
    expect(screen.getByTestId('gantt-range-subtitle')).toHaveTextContent(
      'Website redesign · 5–11 Dec 2026'
    );
    expect(screen.getByTestId('gantt-undated-btn')).toHaveTextContent(
      'Open undated tasks'
    );
    expect(screen.getByTestId('gantt-swipe-helper')).toHaveTextContent(
      'Swipe the date area to explore more days.'
    );
  });

  it('supports State 03 task drill-down, prerequisite navigation, Escape, and Open task board modal handoff', async () => {
    vi.spyOn(api.board, 'getSchedule').mockResolvedValue(initialSchedule);
    vi.spyOn(api.board, 'getBoardWithTasks').mockResolvedValue({
      board: {
        id: 'board-1',
        projectId: 'proj-1',
        projectName: 'Website redesign',
        name: 'Delivery Board',
        userRole: 'Owner',
        columns: [
          {
            id: 'col-1',
            name: 'To do',
            category: ColumnCategory.ToDo,
            position: 'a0',
          },
        ],
        members: [],
      },
      tasks: initialSchedule.tasks,
    });

    renderAt('/projects/proj-1/timeline');

    const bar2 = await screen.findByTestId('gantt-bar-t-2');
    fireEvent.click(bar2);

    const drilldown = await screen.findByTestId('gantt-task-drilldown');
    expect(drilldown).toHaveTextContent('Implement auth flow');
    expect(screen.getByTestId('drilldown-start-date')).toHaveTextContent(
      '11 Dec 2026'
    );
    expect(screen.getByTestId('drilldown-due-date')).toHaveTextContent(
      '15 Dec 2026'
    );
    expect(screen.getByTestId('prereq-card-t-1')).toHaveTextContent(
      'Blocked by WEB-1'
    );

    // Follow prerequisite link inside drill-down
    fireEvent.click(screen.getByTestId('open-prereq-btn-t-1'));
    expect(screen.getByTestId('gantt-task-drilldown')).toHaveTextContent(
      'Design API contract'
    );

    // Escape returns to timeline
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(await screen.findByTestId('gantt-timeline-grid')).toBeInTheDocument();

    // Open bar again and click Open task -> opens ParentTaskDetailsModal on board
    fireEvent.click(screen.getByTestId('gantt-bar-t-1'));
    fireEvent.click(await screen.findByTestId('drilldown-open-task-btn'));

    expect(
      await screen.findByTestId('parent-task-details-modal')
    ).toBeInTheDocument();
    expect(screen.getByTestId('parent-task-details-modal')).toHaveTextContent(
      'Design API contract'
    );
  });

  it('shows State 04 undated tasks list and returns cleanly to timeline', async () => {
    vi.spyOn(api.board, 'getSchedule').mockResolvedValue(initialSchedule);

    renderAt('/projects/proj-1/timeline');

    const undatedBtn = await screen.findByTestId('gantt-undated-btn');
    expect(undatedBtn).toHaveTextContent('View undated tasks (1)');
    fireEvent.click(undatedBtn);

    expect(await screen.findByTestId('gantt-undated-view')).toBeInTheDocument();
    expect(screen.getByTestId('gantt-undated-banner')).toHaveTextContent(
      '1 task needs dates before it can appear on the timeline'
    );
    expect(screen.getByTestId('gantt-undated-item-t-3')).toHaveTextContent(
      'WEB-3 · Polish empty states'
    );
    expect(screen.getByTestId('gantt-undated-item-t-3')).toHaveTextContent(
      'Start date and due date: Not set'
    );

    fireEvent.click(screen.getByTestId('undated-back-btn'));
    expect(await screen.findByTestId('gantt-timeline-grid')).toBeInTheDocument();
  });

  it('shows State 05 refreshed banner and updates bar dates after authoritative reload', async () => {
    const updatedSchedule: ProjectScheduleData = {
      ...initialSchedule,
      tasks: initialSchedule.tasks.map((t) =>
        t.id === 't-1'
          ? {
              ...t,
              startDate: '2026-12-08T00:00:00Z',
              dueDate: '2026-12-12T00:00:00Z',
            }
          : t
      ),
    };

    const getScheduleSpy = vi
      .spyOn(api.board, 'getSchedule')
      .mockResolvedValueOnce(initialSchedule)
      .mockResolvedValueOnce(updatedSchedule);

    renderAt('/projects/proj-1/timeline');
    expect(await screen.findByTestId('gantt-bar-t-1')).toBeInTheDocument();
    expect(screen.getByTestId('gantt-task-row-t-1')).toHaveTextContent(
      '7–10 Dec 2026'
    );

    fireEvent.click(screen.getByTestId('gantt-refresh-btn'));

    expect(await screen.findByTestId('gantt-refreshed-banner')).toHaveTextContent(
      '✓ Timeline refreshed from saved dates.'
    );
    expect(screen.getByTestId('gantt-task-row-t-1')).toHaveTextContent(
      '8–12 Dec 2026'
    );
    expect(getScheduleSpy).toHaveBeenCalledTimes(2);
  });

  it('shows State 07 empty scheduled state when project has no dated tasks', async () => {
    vi.spyOn(api.board, 'getSchedule').mockResolvedValue({
      projectId: 'proj-1',
      tasks: [initialSchedule.tasks[2]],
      dependencies: [],
    });

    renderAt('/projects/proj-1/timeline');

    expect(await screen.findByTestId('gantt-empty-state')).toBeInTheDocument();
    expect(screen.getByTestId('gantt-empty-scheduled-box')).toHaveTextContent(
      'No scheduled tasks yet. Tasks need planned dates to appear on the timeline.'
    );
    expect(screen.getByTestId('gantt-view-tasks-btn')).toBeInTheDocument();
  });

  it('shows State 08 error on initial failure and preserves cached timeline state on refresh failure', async () => {
    const spy = vi
      .spyOn(api.board, 'getSchedule')
      .mockRejectedValueOnce(new Error('Network timeout'))
      .mockResolvedValueOnce(initialSchedule)
      .mockRejectedValueOnce(new Error('Network timeout'));

    renderAt('/projects/proj-1/timeline');

    expect(await screen.findByTestId('gantt-error-state')).toBeInTheDocument();
    expect(screen.getByTestId('gantt-error-box')).toHaveTextContent(
      'Couldn’t load the timeline. Your task dates are unchanged.'
    );
    expect(screen.getByTestId('gantt-back-project-btn')).toBeInTheDocument();

    // Retry recovers into timeline
    fireEvent.click(screen.getByTestId('gantt-retry-btn'));
    expect(await screen.findByTestId('gantt-timeline-grid')).toBeInTheDocument();

    // Shift window before refresh failure so we verify view state is preserved
    fireEvent.click(screen.getByTestId('gantt-next-week-btn'));
    expect(screen.getByTestId('gantt-range-subtitle')).toHaveTextContent(
      '12–25 Dec 2026'
    );

    // Failed refresh keeps prior bars + shifted window intact while alerting
    fireEvent.click(screen.getByTestId('gantt-refresh-btn'));
    expect(
      await screen.findByTestId('gantt-refresh-error-banner')
    ).toHaveTextContent(
      'Couldn’t load the timeline. Your task dates are unchanged.'
    );
    expect(screen.getByTestId('gantt-timeline-grid')).toBeInTheDocument();
    expect(screen.getByTestId('gantt-range-subtitle')).toHaveTextContent(
      '12–25 Dec 2026'
    );
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it('clears timeline data and displays safe access view when project membership is revoked (NOT_FOUND)', async () => {
    vi.spyOn(api.board, 'getSchedule')
      .mockResolvedValueOnce(initialSchedule)
      .mockRejectedValueOnce(
        new ApiError('Project was not found.', 200, [
          { extensions: { code: 'NOT_FOUND' } },
        ])
      );

    renderAt('/projects/proj-1/timeline');
    expect(await screen.findByTestId('gantt-timeline-grid')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('gantt-refresh-btn'));

    await waitFor(() => {
      expect(
        screen.queryByTestId('gantt-timeline-grid')
      ).not.toBeInTheDocument();
      expect(screen.getByTestId('project-access-revoked')).toBeInTheDocument();
    });
  });

  it('navigates cleanly from ProjectsPage and navbar Timeline link', async () => {
    vi.spyOn(api.board, 'getSchedule').mockResolvedValue(initialSchedule);

    renderAt('/projects');
    const cardLink = await screen.findByTestId('project-timeline-link-proj-1');
    expect(cardLink).toHaveAttribute('href', '/projects/proj-1/timeline');

    fireEvent.click(cardLink);
    expect(await screen.findByTestId('gantt-timeline-grid')).toBeInTheDocument();
    expect(screen.getByTestId('nav-timeline-link')).toHaveAttribute(
      'href',
      '/projects/proj-1/timeline'
    );
  });

  it('regression: "Back to boards" navigation works correctly when closing task opened from Timeline', async () => {
    vi.spyOn(api.board, 'getSchedule').mockResolvedValue(initialSchedule);

    // Mock the board lookup that BoardView uses when rendering back navigation
    vi.spyOn(api.board, 'getBoardWithTasks').mockResolvedValue({
      board: { id: 'board-1', projectId: 'proj-1', projectName: 'Website' },
      columns: [],
      tasks: initialSchedule.tasks.filter((task) => task.id === 't-2'),
    });

    const { router } = renderAt('/projects/proj-1/timeline');
    await screen.findByTestId('gantt-timeline-grid');

    // Open drill-down, then open the task on its board
    fireEvent.click(screen.getByTestId('gantt-bar-t-2'));
    await screen.findByTestId('gantt-task-drilldown');
    fireEvent.click(await screen.findByTestId('drilldown-open-task-btn'));
    expect(await screen.findByTestId('parent-task-details-modal')).toBeInTheDocument();

    // Close the modal (simulates "close task details" in the bug report)
    fireEvent.click(screen.getByTestId('close-parent-task-details'));

    // Verify back navigation button appears
    expect(screen.getByTestId('back-to-boards-btn')).toBeInTheDocument();

    // Click "Back to boards" - should navigate with project ID
    fireEvent.click(screen.getByTestId('back-to-boards-btn'));

    // Back-to-boards route carries the project ID in the pathname
    expect(router.state.location.pathname).toBe('/projects/proj-1/boards');
  });
});
