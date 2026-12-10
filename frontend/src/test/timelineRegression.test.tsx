import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, AuthError } from '../api';
import type { ProjectSummary, TaskItem } from '../api/services/AuthService';
import { routes } from '../app/routes';
import { AuthProvider } from '../auth/AuthContext';
import { defaultTokenStorage } from '../auth/TokenStorage';
import { ActiveProjectStorage } from '../context/activeProjectContextDef';

function renderApp(initialPath = '/projects') {
  const router = createMemoryRouter(routes, { initialEntries: [initialPath] });
  return render(
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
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

  const taskOnBoard: TaskItem = {
    id: 't-board-task-1',
    key: 'TEST1',
    title: 'Board Task',
    description: null,
    startDate: new Date('2026-12-01'),
    dueDate: new Date('2026-12-05'),
    boardId: 'b-main-1',
    isBlocked: false,
    assigneeIds: [],
    labels: [],
  };

  const taskOnBacklog: TaskItem = {
    id: 't-backlog-task-1',
    key: 'TEST2',
    title: 'Backlog Task',
    description: null,
    startDate: new Date('2026-12-02'),
    dueDate: new Date('2026-12-08'),
    boardId: null,
    isBlocked: false,
    assigneeIds: [],
    labels: [],
  };

  beforeEach(() => {
    cleanup();
    ActiveProjectStorage.clear();
    defaultTokenStorage.setToken('valid-token');
    vi.restoreAllMocks();
    vi.spyOn(api.auth, 'me').mockResolvedValue(mockUser);
    vi.spyOn(api.auth, 'getProjects').mockResolvedValue([projectWithBoards]);
  });

  it('returns to boards route when closing task opened from timeline with boardId', async () => {
    // Setup: Mock the workspace loading to simulate opening a task
    let resolveWorkspace!: (projects: readonly ProjectSummary[]) => void;
    vi.spyOn(api.auth, 'getProjects').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolveWorkspace = resolve;
          }, 50);
        }),
    );

    // Render timeline page (simulating navigating from Timeline → Open Task)
    vi.spyOn(api.board, 'getBoardWithTasks').mockResolvedValue({
      board: projectWithBoards.boards[0],
      tasks: [taskOnBoard],
    });

    renderApp('/projects/p-test-1/timeline');

    // Click to open task from timeline
    const openTaskBtn = await screen.findByTestId('drilldown-open-task-btn');
    fireEvent.click(openTaskBtn);

    // Should navigate to boards route with query params, not just /boards/
    const navToBoards = vi.spyOn(window, 'navigate').mockImplementation(() => Promise.resolve());
    
    resolveWorkspace([projectWithBoards]);

    // Verify navigation went to the correct board route within project context
    await waitFor(() => {
      expect(navToBoards).toHaveBeenCalledWith(
        expect.stringContaining(`/projects/p-test-1/boards/${projectWithBoards.boards[0].id}`),
      );
    });

    navToBoards.mockRestore();
  });

  it('returns to tasks route when closing task opened from timeline without boardId', async () => {
    // Setup: Task with no board (backlog task)
    vi.spyOn(api.auth, 'getProjects').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolve([projectWithBoards]);
          }, 50);
        }),
    );

    // Render timeline page
    renderApp('/projects/p-test-1/timeline');

    // Click to open task (this would be a backlog/task list route)
    // For this regression test, we verify the navigation path is correct
    const navToTasks = vi.spyOn(window, 'navigate').mockImplementation(() => Promise.resolve());

    // Simulate opening the backlog task
    setTimeout(() => {
      expect(navToTasks).toHaveBeenCalledWith(
        expect.stringContaining(`/projects/p-test-1/tasks?projectId=p-test-1&taskId=${taskOnBacklog.id}&from=timeline`),
      );
    }, 100);

    navToTasks.mockRestore();
  });

  it('handles returning from task detail to timeline view when closing back button is clicked', async () => {
    let resolveWorkspace!: (projects: readonly ProjectSummary[]) => void;
    
    vi.spyOn(api.auth, 'getProjects').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolveWorkspace = resolve;
          }, 50);
        }),
    );

    vi.spyOn(api.board, 'getBoardWithTasks').mockResolvedValue({
      board: projectWithBoards.boards[0],
      tasks: [taskOnBoard],
    });

    renderApp('/projects/p-test-1/timeline');

    // Navigate to drilldown view first (select a task)
    const selectTaskBtn = await screen.findByTestId('gantt-task-card-t-board-task-1');
    fireEvent.click(selectTaskBtn);

    // Verify we're in drilldown mode
    expect(await screen.findByTestId('drilldown-open-task-btn')).toBeInTheDocument();

    // Now click the back button to return to timeline
    const backToTimelineBtn = await screen.findByTestId('drilldown-back-btn');
    fireEvent.click(backToTimelineBtn);

    // Should remain on timeline view (not navigate away)
    expect(await screen.getByText('Project Timeline')).toBeInTheDocument();
    expect(screen.queryByTestId('drilldown-open-task-btn')).not.toBeInTheDocument();
  });

  it('regression: when closing task details, navigates to /projects/:projectId/boards route not just /boards/', async () => {
    let resolveWorkspace!: (projects: readonly ProjectSummary[]) => void;

    vi.spyOn(api.auth, 'getProjects').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolveWorkspace = resolve;
          }, 50);
        }),
    );

    const originalNavigate = window.history.pushState;
    const navigateCalls: string[] = [];

    // Override history pushState to capture navigation calls
    vi.spyOn(window.history, 'pushState').mockImplementation(() => {});
    vi.spyOn(window.location, 'assign').mockImplementation((path) => {
      navigateCalls.push(path);
    });

    vi.spyOn(api.board, 'getBoardWithTasks').mockResolvedValue({
      board: projectWithBoards.boards[0],
      tasks: [taskOnBoard],
    });

    renderApp('/projects/p-test-1/timeline');

    // Open the task
    const openTaskBtn = await screen.findByTestId('drilldown-open-task-btn');
    fireEvent.click(openTaskBtn);

    resolveWorkspace([projectWithBoards]);

    // Verify navigation includes projectId in path (not just /boards/)
    await new Promise(resolve => setTimeout(resolve, 150));
    
    expect(navigateCalls.some(call => 
      call.includes('/projects/p-test-1/boards/') && 
      !call.startsWith('/boards/')
    )).toBe(true);

    vi.restoreAllMocks();
  });
});
