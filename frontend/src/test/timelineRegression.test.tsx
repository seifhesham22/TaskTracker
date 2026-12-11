import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import type { ProjectSummary } from '../api/services/AuthService';
import { routes } from '../app/routes';
import { AuthProvider } from '../auth/AuthContext';
import { defaultTokenStorage } from '../auth/TokenStorage';
import { ActiveProjectStorage } from '../context/activeProjectContextDef';
import { ColumnCategory, type BoardDetails, type TaskItem } from '../domain/models';

function renderApp(initialPath = '/projects') {
  const router = createMemoryRouter(routes, { initialEntries: [initialPath] });
  return {
    router,
    ...render(
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>,
    ),
  };
}

describe('Timeline Navigation Regression Tests', () => {
  const mockUser = { id: 'u-member-1', email: 'mina@local.test' };

  const projectWithBoards: ProjectSummary = {
    id: 'p-test-1',
    key: 'TEST',
    name: 'Test Project',
    description: null,
    role: 'OWNER',
    boards: [
      { id: 'b-main-1', name: 'Main Board' },
      { id: 'b-sprint-1', name: 'Sprint 1' },
    ],
  };

  const mockBoardDetails: BoardDetails = {
    id: 'b-main-1',
    projectId: 'p-test-1',
    projectName: 'Test Project',
    name: 'Main Board',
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
  };

  const taskOnBoard: TaskItem = {
    id: 't-board-task-1',
    readableId: 'TEST-1',
    number: 1,
    title: 'Board Task',
    description: null,
    status: ColumnCategory.ToDo,
    columnId: 'col-1',
    startDate: '2026-12-01T00:00:00Z',
    dueDate: '2026-12-05T00:00:00Z',
    boardId: 'b-main-1',
    assigneeIds: [],
  };

  const taskOnBacklog: TaskItem = {
    id: 't-backlog-task-1',
    readableId: 'TEST-2',
    number: 2,
    title: 'Backlog Task',
    description: null,
    status: ColumnCategory.Backlog,
    columnId: 'col-1',
    startDate: '2026-12-02T00:00:00Z',
    dueDate: '2026-12-08T00:00:00Z',
    boardId: '',
    assigneeIds: [],
  };

  beforeEach(() => {
    cleanup();
    ActiveProjectStorage.clear();
    defaultTokenStorage.setToken('valid-token');
    vi.restoreAllMocks();
    vi.spyOn(api.auth, 'me').mockResolvedValue(mockUser);
    vi.spyOn(api.auth, 'getProjects').mockResolvedValue([projectWithBoards]);
    vi.spyOn(api.board, 'getSchedule').mockResolvedValue({
      projectId: 'p-test-1',
      tasks: [taskOnBoard, taskOnBacklog],
      dependencies: [],
    });
  });

  it('navigates to board route with taskId query params when opening a task with boardId', async () => {
    vi.spyOn(api.board, 'getBoardWithTasks').mockResolvedValue({
      board: mockBoardDetails,
      tasks: [taskOnBoard],
    });

    const { router } = renderApp('/projects/p-test-1/timeline');

    const bar = await screen.findByTestId('gantt-bar-t-board-task-1');
    fireEvent.click(bar);

    const openTaskBtn = await screen.findByTestId('drilldown-open-task-btn');
    fireEvent.click(openTaskBtn);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/boards/${mockBoardDetails.id}`);
      expect(router.state.location.search).toContain(`taskId=${taskOnBoard.id}`);
      expect(router.state.location.search).toContain('from=timeline');
    });
  });

  it('navigates to tasks route when opening a task from timeline without boardId', async () => {
    vi.spyOn(api.board, 'getBoardWithTasks').mockResolvedValue({
      board: mockBoardDetails,
      tasks: [taskOnBacklog],
    });

    const { router } = renderApp('/projects/p-test-1/timeline');

    const bar = await screen.findByTestId('gantt-bar-t-backlog-task-1');
    fireEvent.click(bar);

    const openTaskBtn = await screen.findByTestId('drilldown-open-task-btn');
    fireEvent.click(openTaskBtn);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/tasks');
      expect(router.state.location.search).toContain(`taskId=${taskOnBacklog.id}`);
      expect(router.state.location.search).toContain('from=timeline');
    });
  });

  it('handles returning from task drill-down to timeline view when back button is clicked', async () => {
    renderApp('/projects/p-test-1/timeline');

    const selectTaskBtn = await screen.findByTestId('gantt-bar-t-board-task-1');
    fireEvent.click(selectTaskBtn);

    expect(await screen.findByTestId('drilldown-open-task-btn')).toBeInTheDocument();

    const backToTimelineBtn = await screen.findByTestId('drilldown-back-btn');
    fireEvent.click(backToTimelineBtn);

    expect(await screen.findByTestId('gantt-timeline-grid')).toBeInTheDocument();
    expect(screen.queryByTestId('drilldown-open-task-btn')).not.toBeInTheDocument();
  });
});
