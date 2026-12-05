import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../api';
import { routes } from '../app/routes';
import { AuthProvider } from '../auth/AuthContext';
import { defaultTokenStorage } from '../auth/TokenStorage';
import {
  ColumnCategory,
  TaskPriority,
  type BoardDetails,
  type TaskItem,
} from '../domain/models';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  );
}

describe('[US-19] Frontend web - Planned task dates', () => {
  const boardId = 'b-sched-1';
  const projectId = 'p-sched-1';

  const makeBoard = (userRole: string): BoardDetails => ({
    id: boardId,
    projectId,
    projectName: 'Website redesign',
    name: 'Sprint 4',
    userRole,
    columns: [
      { id: 'c-todo', name: 'To do', category: ColumnCategory.ToDo, position: '1' },
      { id: 'c-prog', name: 'In progress', category: ColumnCategory.InProgress, position: '2' },
      { id: 'c-done', name: 'Done', category: ColumnCategory.Done, position: '3' },
    ],
    members: [],
  });

  const makeTask = (overrides: Partial<TaskItem> = {}): TaskItem => ({
    id: 't-sched-24',
    readableId: 'TES-24',
    number: 24,
    boardId,
    title: 'Prepare launch checklist',
    description: 'Finalize items for release',
    status: ColumnCategory.ToDo,
    columnId: 'c-todo',
    columnName: 'To do',
    position: '1',
    priority: TaskPriority.High,
    assigneeIds: [],
    startDate: '2026-12-07T00:00:00Z',
    dueDate: '2026-12-11T00:00:00Z',
    ...overrides,
  });

  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
    defaultTokenStorage.setToken('valid-token');
    vi.spyOn(api.auth, 'me').mockResolvedValue({ id: 'u-1', email: 'mina@local.test' });
    vi.spyOn(api.auth, 'getProjects').mockResolvedValue([
      {
        id: projectId,
        key: 'TES',
        name: 'Website redesign',
        role: 'WRITER',
        boards: [{ id: boardId, name: 'Sprint 4' }],
      },
    ]);
  });

  it('States 01, 02, 04, 05: opens Task schedule from Task details, picks start & due dates in calendar, prevents duplicate submits while saving, and updates task & schedule', async () => {
    let savedTask = makeTask({ startDate: null, dueDate: null });
    vi.spyOn(api.board, 'getBoardWithTasks').mockImplementation(async () => ({
      board: makeBoard('WRITER'),
      tasks: [savedTask],
    }));

    let resolveUpdate!: (task: TaskItem) => void;
    const updateSpy = vi.spyOn(api.board, 'updateTask').mockImplementation(
      (input) =>
        new Promise((resolve) => {
          resolveUpdate = (t) => {
            savedTask = {
              ...savedTask,
              startDate: input.startDate !== undefined ? input.startDate : savedTask.startDate,
              dueDate: input.dueDate !== undefined ? input.dueDate : savedTask.dueDate,
              ...t,
            };
            resolve(savedTask);
          };
        })
    );

    vi.spyOn(api.board, 'getSchedule').mockImplementation(async () => ({
      projectId,
      tasks: [savedTask],
      dependencies: [],
    }));

    renderAt(`/boards/${boardId}`);

    // Open Task details -> Task schedule
    fireEvent.click(await screen.findByTestId('open-task-t-sched-24'));
    expect(screen.getByTestId('task-details-start-date')).toHaveTextContent('Start date: Not set');
    expect(screen.getByTestId('task-details-due-date')).toHaveTextContent('Due date: Not set');

    fireEvent.click(screen.getByTestId('open-task-schedule-btn'));
    const dialog = await screen.findByTestId('task-schedule-dialog');
    expect(within(dialog).getByRole('heading', { level: 3, name: 'Task schedule' })).toBeInTheDocument();
    expect(within(dialog).getByText('TES-24 · Prepare launch checklist')).toBeInTheDocument();

    // State 02: Open Planned start date calendar picker
    fireEvent.click(screen.getByTestId('schedule-start-date-btn'));
    expect(await screen.findByRole('heading', { level: 3, name: 'Choose start date' })).toBeInTheDocument();

    // Navigate to December 2026 if calendar opened on another month
    while (screen.getByTestId('calendar-month-label').textContent !== 'December 2026') {
      fireEvent.click(screen.getByTestId('calendar-next-month-btn'));
    }

    fireEvent.click(screen.getByTestId('calendar-day-2026-12-07'));
    expect(screen.getByTestId('calendar-selected-caption')).toHaveTextContent(
      'Selected: Monday, 7 December 2026'
    );
    expect(screen.getByTestId('calendar-confirm-btn')).toHaveTextContent('Use 7 December');
    fireEvent.click(screen.getByTestId('calendar-confirm-btn'));

    expect(screen.getByTestId('schedule-start-date-btn')).toHaveTextContent('7 Dec 2026');

    // State 02: Open Due date calendar picker (defaults to start month Dec 2026)
    fireEvent.click(screen.getByTestId('schedule-due-date-btn'));
    expect(await screen.findByRole('heading', { level: 3, name: 'Choose due date' })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('calendar-day-2026-12-11'));
    expect(screen.getByTestId('calendar-confirm-btn')).toHaveTextContent('Use 11 December');
    fireEvent.click(screen.getByTestId('calendar-confirm-btn'));

    expect(screen.getByTestId('schedule-due-date-btn')).toHaveTextContent('11 Dec 2026');

    // State 04: Saving prevents duplicate submit
    const saveBtn = screen.getByTestId('schedule-save-btn');
    fireEvent.click(saveBtn);

    expect(screen.getByTestId('schedule-save-btn')).toHaveTextContent('Saving…');
    expect(screen.getByTestId('schedule-save-btn')).toBeDisabled();
    expect(screen.getByTestId('schedule-cancel-btn')).toBeDisabled();
    fireEvent.click(screen.getByTestId('schedule-save-btn'));
    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(updateSpy).toHaveBeenCalledWith({
      taskId: 't-sched-24',
      startDate: '2026-12-07T00:00:00Z',
      dueDate: '2026-12-11T00:00:00Z',
    });

    // Resolve save -> State 05
    resolveUpdate({
      ...savedTask,
      startDate: '2026-12-07T00:00:00Z',
      dueDate: '2026-12-11T00:00:00Z',
    });

    const savedBanner = await screen.findByTestId('schedule-saved-banner');
    expect(savedBanner).toHaveTextContent(
      '✓ Schedule saved. Dates updated on the task and timeline.'
    );
    expect(screen.getByTestId('schedule-start-date-btn')).toHaveTextContent('7 Dec 2026');
    expect(screen.getByTestId('schedule-due-date-btn')).toHaveTextContent('11 Dec 2026');

    fireEvent.click(screen.getByTestId('schedule-back-to-task-btn'));

    // Verify task details and schedule agree
    expect(await screen.findByTestId('task-details-start-date')).toHaveTextContent(
      'Start date: Dec 7, 2026'
    );
    expect(screen.getByTestId('task-details-due-date')).toHaveTextContent(
      'Due date: Dec 11, 2026'
    );
    const scheduleData = await api.board.getSchedule(projectId);
    expect(scheduleData.tasks[0].startDate).toBe('2026-12-07T00:00:00Z');
    expect(scheduleData.tasks[0].dueDate).toBe('2026-12-11T00:00:00Z');
  });

  it('State 03: rejects due date before start date inline, focuses Due date control, and does not save', async () => {
    vi.spyOn(api.board, 'getBoardWithTasks').mockResolvedValue({
      board: makeBoard('WRITER'),
      tasks: [makeTask()],
    });
    const updateSpy = vi.spyOn(api.board, 'updateTask');

    renderAt(`/boards/${boardId}`);

    fireEvent.click(await screen.findByTestId('open-task-t-sched-24'));
    fireEvent.click(screen.getByTestId('open-task-schedule-btn'));

    // Change due date to Dec 6 (earlier than start date Dec 7)
    fireEvent.click(await screen.findByTestId('schedule-due-date-btn'));
    fireEvent.click(screen.getByTestId('calendar-day-2026-12-06'));
    fireEvent.click(screen.getByTestId('calendar-confirm-btn'));

    const errorEl = await screen.findByTestId('schedule-due-error');
    expect(errorEl).toHaveTextContent('Due date must be on or after the start date.');
    expect(screen.getByTestId('schedule-due-date-btn')).toHaveAttribute('aria-invalid', 'true');

    fireEvent.click(screen.getByTestId('schedule-save-btn'));
    expect(updateSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('schedule-due-date-btn')).toHaveFocus();
  });

  it('State 06: preserves draft dates on save failure and allows immediate retry', async () => {
    const initial = makeTask();
    vi.spyOn(api.board, 'getBoardWithTasks').mockResolvedValue({
      board: makeBoard('OWNER'),
      tasks: [initial],
    });

    const updateSpy = vi
      .spyOn(api.board, 'updateTask')
      .mockRejectedValueOnce(new ApiError('Server error', 500, null))
      .mockResolvedValueOnce({
        ...initial,
        dueDate: '2026-12-15T00:00:00Z',
      });

    renderAt(`/boards/${boardId}`);

    fireEvent.click(await screen.findByTestId('open-task-t-sched-24'));
    fireEvent.click(screen.getByTestId('open-task-schedule-btn'));

    // Change only dueDate to 15 Dec 2026
    fireEvent.click(await screen.findByTestId('schedule-due-date-btn'));
    fireEvent.click(screen.getByTestId('calendar-day-2026-12-15'));
    fireEvent.click(screen.getByTestId('calendar-confirm-btn'));

    fireEvent.click(screen.getByTestId('schedule-save-btn'));

    const errorBanner = await screen.findByTestId('schedule-save-error');
    expect(errorBanner).toHaveTextContent('Couldn’t save the schedule. Your dates are kept.');
    // Draft stays at 7 Dec / 15 Dec
    expect(screen.getByTestId('schedule-start-date-btn')).toHaveTextContent('7 Dec 2026');
    expect(screen.getByTestId('schedule-due-date-btn')).toHaveTextContent('15 Dec 2026');

    // Retry immediately — only modified dueDate is sent
    fireEvent.click(screen.getByTestId('schedule-save-btn'));

    expect(await screen.findByTestId('schedule-saved-banner')).toHaveTextContent(
      '✓ Schedule saved. Dates updated on the task and timeline.'
    );
    expect(updateSpy).toHaveBeenLastCalledWith({
      taskId: 't-sched-24',
      dueDate: '2026-12-15T00:00:00Z',
    });
  });

  it('States 07 & 08: clears draft dates explicitly with preview notice and saves cleared undated schedule', async () => {
    const initial = makeTask();
    vi.spyOn(api.board, 'getBoardWithTasks').mockResolvedValue({
      board: makeBoard('WRITER'),
      tasks: [initial],
    });
    const updateSpy = vi.spyOn(api.board, 'updateTask').mockResolvedValueOnce({
      ...initial,
      startDate: null,
      dueDate: null,
    });

    renderAt(`/boards/${boardId}`);

    fireEvent.click(await screen.findByTestId('open-task-t-sched-24'));
    fireEvent.click(screen.getByTestId('open-task-schedule-btn'));

    // State 07: Clear dates in draft
    fireEvent.click(await screen.findByTestId('schedule-clear-dates-btn'));
    expect(screen.getByTestId('schedule-start-date-btn')).toHaveTextContent('Not set');
    expect(screen.getByTestId('schedule-due-date-btn')).toHaveTextContent('Not set');
    expect(screen.getByTestId('schedule-draft-cleared-banner')).toHaveTextContent(
      'Dates will be removed when you save. This does not delete the task.'
    );

    // Save cleared dates -> State 08
    fireEvent.click(screen.getByTestId('schedule-save-btn'));

    expect(updateSpy).toHaveBeenCalledWith({
      taskId: 't-sched-24',
      startDate: null,
      dueDate: null,
    });
    expect(await screen.findByTestId('schedule-saved-banner')).toHaveTextContent(
      '✓ Dates cleared. This task is now listed as undated.'
    );

    fireEvent.click(screen.getByTestId('schedule-back-to-task-btn'));
    expect(await screen.findByTestId('task-details-start-date')).toHaveTextContent(
      'Start date: Not set'
    );
    expect(screen.getByTestId('task-details-due-date')).toHaveTextContent('Due date: Not set');
  });

  it('State 09: prompts to protect the saved schedule when cancelling an unsaved change', async () => {
    vi.spyOn(api.board, 'getBoardWithTasks').mockResolvedValue({
      board: makeBoard('WRITER'),
      tasks: [makeTask()],
    });
    const updateSpy = vi.spyOn(api.board, 'updateTask');

    renderAt(`/boards/${boardId}`);

    fireEvent.click(await screen.findByTestId('open-task-t-sched-24'));
    fireEvent.click(screen.getByTestId('open-task-schedule-btn'));

    // Modify draft due date
    fireEvent.click(await screen.findByTestId('schedule-due-date-btn'));
    fireEvent.click(screen.getByTestId('calendar-day-2026-12-20'));
    fireEvent.click(screen.getByTestId('calendar-confirm-btn'));

    // Attempt cancel
    fireEvent.click(screen.getByTestId('schedule-cancel-btn'));
    expect(await screen.findByTestId('discard-changes-dialog')).toBeInTheDocument();

    // Discard and confirm saved schedule remains intact
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    await waitFor(() => {
      expect(screen.queryByTestId('task-schedule-dialog')).not.toBeInTheDocument();
    });

    expect(updateSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('task-details-start-date')).toHaveTextContent(
      'Start date: Dec 7, 2026'
    );
    expect(screen.getByTestId('task-details-due-date')).toHaveTextContent(
      'Due date: Dec 11, 2026'
    );
  });

  it('State 10: displays read-only schedule view for READER without save or clear controls', async () => {
    vi.spyOn(api.auth, 'getProjects').mockResolvedValue([
      {
        id: projectId,
        key: 'TES',
        name: 'Website redesign',
        role: 'READER',
        boards: [{ id: boardId, name: 'Sprint 4' }],
      },
    ]);
    vi.spyOn(api.board, 'getBoardWithTasks').mockResolvedValue({
      board: makeBoard('READER'),
      tasks: [makeTask()],
    });

    renderAt(`/boards/${boardId}`);

    fireEvent.click(await screen.findByTestId('open-task-t-sched-24'));
    const viewSchedBtn = screen.getByTestId('open-task-schedule-btn');
    expect(viewSchedBtn).toHaveTextContent('View schedule');
    fireEvent.click(viewSchedBtn);

    expect(await screen.findByTestId('schedule-readonly-notice')).toHaveTextContent(
      'Read-only access. Only Writers and Owners can edit the task schedule.'
    );
    expect(screen.getByTestId('schedule-start-date-btn')).toBeDisabled();
    expect(screen.getByTestId('schedule-due-date-btn')).toBeDisabled();
    expect(screen.queryByTestId('schedule-save-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('schedule-clear-dates-btn')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('schedule-back-to-task-btn'));
    expect(screen.queryByTestId('task-schedule-dialog')).not.toBeInTheDocument();
  });
});
