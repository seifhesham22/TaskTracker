import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { CloseSprintScreen, CreateSprintScreen, SprintDetailScreen, SprintListScreen, StartSprintScreen } from '../src/components/sprints/SprintScreens';
import { API_URL, BOARD_ID, gqlError, mockFetch } from '../test-utils/fakeBackend';

const PROJECT_ID = '01a18766-48a1-7b2e-9c3f-5d6e7f809a1b';
const PLANNED_ID = '01a18766-48b5-7fb8-a04c-13e1bf648d01';
const ACTIVE_ID = '01a18766-48b5-7fb8-a04c-13e1bf648d02';
const CLOSED_ID = '01a18766-48b5-7fb8-a04c-13e1bf648d03';
const TASK_ID = '01a18766-8315-7c9c-90fd-5657de973481';

const task = (overrides: Record<string, unknown> = {}) => ({
  id: TASK_ID,
  readableId: 'TES-1',
  title: 'Release checklist',
  status: 'IN_PROGRESS',
  storyPoints: 3,
  sprintId: ACTIVE_ID,
  column: { category: 'IN_PROGRESS' },
  ...overrides,
});

const sprint = (status: 'PLANNED' | 'ACTIVE' | 'CLOSED', overrides: Record<string, unknown> = {}) => ({
  id: status === 'PLANNED' ? PLANNED_ID : status === 'ACTIVE' ? ACTIVE_ID : CLOSED_ID,
  projectId: PROJECT_ID,
  boardId: BOARD_ID,
  name: `Sprint ${status === 'PLANNED' ? '5' : status === 'ACTIVE' ? '4' : '3'}`,
  durationDays: 14,
  startDate: status === 'PLANNED' ? null : '2026-12-07T00:00:00Z',
  endDate: status === 'PLANNED' ? null : '2026-12-20T00:00:00Z',
  status,
  closedAt: status === 'CLOSED' ? '2026-12-20T16:42:10Z' : null,
  totalStoryPoints: status === 'PLANNED' ? 0 : 3,
  tasks: status === 'PLANNED' ? [] : [task({ column: { category: 'DONE' }, status: 'DONE' })],
  finishedTasks: status === 'CLOSED' ? [{ id: TASK_ID, readableId: 'TES-1', title: 'Release checklist', status: 'DONE' }] : [],
  unfinishedTasks: status === 'CLOSED' ? [{ id: 'task-2', readableId: 'TES-2', title: 'Write guide', status: 'CANCELLED', sprintId: null }] : [],
  ...overrides,
});

const workspaceResponse = (sprints: ReturnType<typeof sprint>[] = [], role = 'OWNER', isArchived = false) => ({
  body: { data: {
    board: { id: BOARD_ID, projectId: PROJECT_ID, name: 'Product board', sprints },
    activeProjects: isArchived ? [] : [{ id: PROJECT_ID, name: 'Website redesign', role, isArchived: false, boards: [{ id: BOARD_ID }] }],
    archivedProjects: isArchived ? [{ id: PROJECT_ID, name: 'Website redesign', role, isArchived: true, boards: [{ id: BOARD_ID }] }] : [],
  } },
});

const backlogResponse = (items: unknown[] = [], options: { page?: number; pageSize?: number; totalCount?: number } = {}) => {
  const page = options.page ?? 1;
  const pageSize = options.pageSize ?? 20;
  const totalCount = options.totalCount ?? items.length;
  const totalPages = totalCount === 0 ? 0 : Math.ceil(totalCount / pageSize);
  return { body: { data: { backlog: {
    items,
    totalCount,
    page,
    pageSize,
    totalPages,
    hasNextPage: page < totalPages,
    hasPreviousPage: page > 1,
  } } } };
};

const callBody = (fetchMock: jest.Mock, index: number) => JSON.parse((fetchMock.mock.calls[index][1] as RequestInit).body as string);

beforeEach(() => {
  process.env.EXPO_PUBLIC_API_URL = API_URL;
});

async function renderSprints(url: string, routes: Record<string, unknown>) {
  return renderRouter(routes as Parameters<typeof renderRouter>[0], { initialUrl: url });
}

describe('sprint board screens', () => {
  it('shows planned, active, and closed sprints with saved status and dates', async () => {
    mockFetch(workspaceResponse([sprint('ACTIVE'), sprint('CLOSED'), sprint('PLANNED')]));
    await renderSprints(`/sprints/${BOARD_ID}`, { 'sprints/[boardId]/index': SprintListScreen });

    expect(await screen.findByTestId(`sprint-card-${ACTIVE_ID}`)).toBeOnTheScreen();
    expect(screen.getByTestId(`sprint-card-${PLANNED_ID}`)).toBeOnTheScreen();
    expect(screen.getByTestId(`sprint-card-${CLOSED_ID}`)).toBeOnTheScreen();
    expect(screen.getByText('14 days · 2 weeks · 7–20 Dec 2026 · 1 task')).toBeOnTheScreen();
    expect(screen.getByText('14 days · 2 weeks · Dates not set · 0 tasks')).toBeOnTheScreen();
    expect(screen.getByText(/1 finished \/ 1 unfinished/)).toBeOnTheScreen();
    expect(screen.getByTestId('create-sprint')).toBeOnTheScreen();
  });

  it('hides lifecycle actions for Writers and shows the read-only project view', async () => {
    mockFetch(workspaceResponse([sprint('ACTIVE'), sprint('PLANNED')], 'WRITER'));
    await renderSprints(`/sprints/${BOARD_ID}`, { 'sprints/[boardId]/index': SprintListScreen });

    expect(await screen.findByTestId('sprint-role-note')).toBeOnTheScreen();
    expect(screen.queryByTestId('create-sprint')).not.toBeOnTheScreen();
    expect(screen.queryByTestId(`start-sprint-${PLANNED_ID}`)).not.toBeOnTheScreen();
    expect(screen.queryByTestId(`close-sprint-${ACTIVE_ID}`)).not.toBeOnTheScreen();
  });

  it('shows no sprints as an empty state and only offers creation to the Owner', async () => {
    mockFetch(workspaceResponse([]));
    await renderSprints(`/sprints/${BOARD_ID}`, { 'sprints/[boardId]/index': SprintListScreen });
    expect(await screen.findByTestId('sprints-empty')).toBeOnTheScreen();
    expect(screen.getByTestId('create-sprint')).toBeOnTheScreen();
  });

  it('keeps archived project sprints visible while hiding lifecycle changes', async () => {
    mockFetch(workspaceResponse([sprint('ACTIVE')], 'OWNER', true));
    await renderSprints(`/sprints/${BOARD_ID}`, { 'sprints/[boardId]/index': SprintListScreen });
    expect(await screen.findByTestId('sprint-archived-note')).toBeOnTheScreen();
    expect(screen.getByTestId(`sprint-card-${ACTIVE_ID}`)).toBeOnTheScreen();
    expect(screen.queryByTestId('create-sprint')).not.toBeOnTheScreen();
    expect(screen.queryByTestId(`close-sprint-${ACTIVE_ID}`)).not.toBeOnTheScreen();
  });
});

describe('sprint creation form', () => {
  it('rejects empty names and invalid durations before sending a mutation', async () => {
    const fetchMock = mockFetch(workspaceResponse([]));
    await renderSprints(`/sprints/${BOARD_ID}/create`, { 'sprints/[boardId]/create': CreateSprintScreen });
    await screen.findByTestId('sprint-name-input');

    await fireEvent.changeText(screen.getByTestId('sprint-duration-input'), '0');
    await fireEvent.press(screen.getByTestId('submit-create-sprint'));

    expect(await screen.findByTestId('sprint-name-error')).toHaveTextContent('Enter a sprint name.');
    expect(screen.getByTestId('sprint-duration-error')).toHaveTextContent('Enter a whole number from 1 to 30.');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('trims the name and keeps entries when the backend rejects a duplicate', async () => {
    const fetchMock = mockFetch(
      workspaceResponse([]),
      { body: gqlError('BAD_USER_INPUT', "A sprint named 'Sprint 5' already exists on this board.") },
    );
    await renderSprints(`/sprints/${BOARD_ID}/create`, { 'sprints/[boardId]/create': CreateSprintScreen });
    await screen.findByTestId('sprint-name-input');
    await fireEvent.changeText(screen.getByTestId('sprint-name-input'), '  Sprint 5  ');
    await fireEvent.changeText(screen.getByTestId('sprint-duration-input'), '14');
    await fireEvent.press(screen.getByTestId('submit-create-sprint'));

    expect(await screen.findByText("A sprint named 'Sprint 5' already exists on this board.")).toBeOnTheScreen();
    expect(screen.getByTestId('sprint-name-input').props.value).toBe('  Sprint 5  ');
    expect(callBody(fetchMock, 1).variables.input).toEqual({ boardId: BOARD_ID, name: 'Sprint 5', durationDays: 14 });
    expect(callBody(fetchMock, 1).variables.input).not.toHaveProperty('startDate');
  });
});

describe('sprint planning and closure', () => {
  it('does not offer to start a planned sprint while another sprint is active', async () => {
    const fetchMock = mockFetch(workspaceResponse([sprint('ACTIVE'), sprint('PLANNED')]));
    await renderSprints(`/sprints/${BOARD_ID}/start?sprintId=${PLANNED_ID}`, { 'sprints/[boardId]/start': StartSprintScreen });
    expect(await screen.findByTestId('view-active-sprint')).toBeOnTheScreen();
    expect(screen.queryByTestId('confirm-start-sprint')).not.toBeOnTheScreen();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('plans selected backlog tasks with saved backend data and keeps the backlog filter board-scoped', async () => {
    const availableTask = { id: TASK_ID, readableId: 'TES-1', title: 'Release checklist', status: 'IN_PROGRESS', priority: null, storyPoints: 3, boardId: BOARD_ID, column: { name: 'In progress' } };
    const fetchMock = mockFetch(
      workspaceResponse([sprint('PLANNED')]),
      backlogResponse([availableTask]),
      { body: { data: { addTasksToSprint: { id: PLANNED_ID, totalStoryPoints: 3, tasks: [task({ sprintId: PLANNED_ID })] } } } },
      workspaceResponse([sprint('PLANNED', { tasks: [task({ sprintId: PLANNED_ID })], totalStoryPoints: 3 })]),
      backlogResponse([]),
    );
    await renderSprints(`/sprints/${BOARD_ID}/detail?sprintId=${PLANNED_ID}`, { 'sprints/[boardId]/detail': SprintDetailScreen });

    await fireEvent.press(await screen.findByTestId(`select-task-${TASK_ID}`));
    await fireEvent.press(screen.getByTestId('add-sprint-tasks'));
    await waitFor(() => expect(callBody(fetchMock, 2).variables.input).toEqual({ sprintId: PLANNED_ID, taskIds: [TASK_ID] }));
    expect(callBody(fetchMock, 1).variables.where).toEqual({ boardId: { eq: BOARD_ID }, sprintId: { eq: null } });
    expect(await screen.findByText('Tasks added to the sprint.')).toBeOnTheScreen();
    expect(screen.getByTestId('sprint-status')).not.toHaveTextContent(/\b\d+ points?\b/);
  });

  it('keeps task selection while moving between paginated backlog pages', async () => {
    const first = { id: TASK_ID, readableId: 'TES-1', title: 'Release checklist', status: 'IN_PROGRESS', priority: null, storyPoints: 3, boardId: BOARD_ID, column: { name: 'In progress' } };
    const second = { id: '01a18766-8315-7c9c-90fd-5657de973482', readableId: 'TES-2', title: 'Write guide', status: 'BACKLOG', priority: null, storyPoints: null, boardId: BOARD_ID, column: { name: 'Backlog' } };
    const fetchMock = mockFetch(
      workspaceResponse([sprint('PLANNED')]),
      backlogResponse([first], { pageSize: 1, totalCount: 2 }),
      backlogResponse([second], { page: 2, pageSize: 1, totalCount: 2 }),
      backlogResponse([first], { pageSize: 1, totalCount: 2 }),
      { body: { data: { addTasksToSprint: { id: PLANNED_ID, totalStoryPoints: 3, tasks: [task({ sprintId: PLANNED_ID }), task({ id: second.id, readableId: second.readableId, title: second.title, storyPoints: null, sprintId: PLANNED_ID })] } } } },
      workspaceResponse([sprint('PLANNED', { tasks: [task({ sprintId: PLANNED_ID }), task({ id: second.id, readableId: second.readableId, title: second.title, storyPoints: null, sprintId: PLANNED_ID })] })]),
      backlogResponse([]),
    );
    await renderSprints(`/sprints/${BOARD_ID}/detail?sprintId=${PLANNED_ID}`, { 'sprints/[boardId]/detail': SprintDetailScreen });

    await fireEvent.press(await screen.findByTestId(`select-task-${TASK_ID}`));
    await fireEvent.press(screen.getByTestId('next-sprint-backlog-page'));
    expect(await screen.findByTestId('select-task-01a18766-8315-7c9c-90fd-5657de973482')).toBeOnTheScreen();
    expect(screen.getByTestId('sprint-selection-summary')).toHaveTextContent(/TES-1 Release checklist/);
    await fireEvent.press(screen.getByTestId('select-task-01a18766-8315-7c9c-90fd-5657de973482'));
    expect(screen.getByTestId('sprint-selection-summary')).toHaveTextContent(/Selected: 2 items/);
    await fireEvent.press(screen.getByTestId('previous-sprint-backlog-page'));

    expect((await screen.findByTestId(`select-task-${TASK_ID}`)).props.accessibilityState).toMatchObject({ checked: true, disabled: false });
    expect(screen.getByTestId('sprint-selection-summary')).toHaveTextContent(/TES-2 Write guide/);
    expect(callBody(fetchMock, 1).variables.page).toBe(1);
    expect(callBody(fetchMock, 2).variables.page).toBe(2);
    expect(callBody(fetchMock, 3).variables.page).toBe(1);
    expect(screen.getByTestId('sprint-backlog-page')).toHaveTextContent('Backlog · 1–1 of 2 items · Page 1 of 2');

    await fireEvent.press(screen.getByTestId('add-sprint-tasks'));
    expect(await screen.findByText('Tasks added to the sprint.')).toBeOnTheScreen();
    expect(callBody(fetchMock, 4).variables.input).toEqual({ sprintId: PLANNED_ID, taskIds: [TASK_ID, second.id] });
  });

  it('keeps Readers read-only on the planning screen', async () => {
    const availableTask = { id: TASK_ID, readableId: 'TES-1', title: 'Release checklist', status: 'IN_PROGRESS', priority: null, storyPoints: 3, boardId: BOARD_ID, column: { name: 'In progress' } };
    const fetchMock = mockFetch(workspaceResponse([sprint('PLANNED')], 'READER'), backlogResponse([availableTask]));
    await renderSprints(`/sprints/${BOARD_ID}/detail?sprintId=${PLANNED_ID}`, { 'sprints/[boardId]/detail': SprintDetailScreen });

    expect(await screen.findByTestId('sprint-read-only')).toHaveTextContent(/Reader view/);
    expect(screen.queryByTestId(`select-task-${TASK_ID}`)).not.toBeOnTheScreen();
    expect(screen.queryByTestId('add-sprint-tasks')).not.toBeOnTheScreen();
    expect(screen.queryByTestId(`task-action-${TASK_ID}`)).not.toBeOnTheScreen();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('requires confirmation before removing a task and cancellation sends no mutation', async () => {
    const fetchMock = mockFetch(workspaceResponse([sprint('ACTIVE')]), backlogResponse([]));
    await renderSprints(`/sprints/${BOARD_ID}/detail?sprintId=${ACTIVE_ID}`, { 'sprints/[boardId]/detail': SprintDetailScreen });
    await fireEvent.press(await screen.findByTestId(`task-action-${TASK_ID}`));

    expect(await screen.findByTestId('confirm-remove-sprint-task')).toBeOnTheScreen();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await fireEvent.press(screen.getByTestId('cancel-remove-sprint-task'));
    expect(screen.queryByTestId('confirm-remove-sprint-task')).not.toBeOnTheScreen();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('returns a confirmed removal to the refreshed backlog without changing its task details', async () => {
    const returnedTask = { id: TASK_ID, readableId: 'TES-1', title: 'Release checklist', status: 'IN_PROGRESS', priority: null, storyPoints: 3, boardId: BOARD_ID, column: { name: 'In progress' } };
    const fetchMock = mockFetch(
      workspaceResponse([sprint('ACTIVE')]),
      backlogResponse([]),
      { body: { data: { removeTasksFromSprint: { id: ACTIVE_ID, totalStoryPoints: 0, tasks: [] } } } },
      workspaceResponse([sprint('ACTIVE', { tasks: [], totalStoryPoints: 0 })]),
      backlogResponse([returnedTask]),
    );
    await renderSprints(`/sprints/${BOARD_ID}/detail?sprintId=${ACTIVE_ID}`, { 'sprints/[boardId]/detail': SprintDetailScreen });
    await fireEvent.press(await screen.findByTestId(`task-action-${TASK_ID}`));
    await fireEvent.press(screen.getByTestId('confirm-remove-sprint-task'));

    expect(await screen.findByText('Task returned to the backlog. Its status and other task details were preserved.')).toBeOnTheScreen();
    expect(await screen.findByText('In progress · 3 points')).toBeOnTheScreen();
    expect(callBody(fetchMock, 2).variables.input).toEqual({ sprintId: ACTIVE_ID, taskIds: [TASK_ID] });
  });

  it('keeps the whole selection after an all-or-nothing conflict and links to the sprint that owns the task', async () => {
    const availableTask = { id: TASK_ID, readableId: 'TES-1', title: 'Release checklist', status: 'IN_PROGRESS', priority: null, storyPoints: 3, boardId: BOARD_ID, column: { name: 'In progress' } };
    const sprints = [sprint('ACTIVE'), sprint('PLANNED')];
    const fetchMock = mockFetch(
      workspaceResponse(sprints),
      backlogResponse([availableTask]),
      { body: gqlError('BAD_USER_INPUT', "TES-1 is already in sprint 'Sprint 4'. Remove it from that sprint first.") },
      workspaceResponse(sprints),
      backlogResponse([]),
      workspaceResponse(sprints),
      backlogResponse([]),
    );
    const router = await renderSprints(`/sprints/${BOARD_ID}/detail?sprintId=${PLANNED_ID}`, {
      'sprints/[boardId]/detail': SprintDetailScreen,
    });
    await fireEvent.press(await screen.findByTestId(`select-task-${TASK_ID}`));
    await fireEvent.press(screen.getByTestId('add-sprint-tasks'));

    expect(await screen.findByTestId('sprint-conflict-selection')).toHaveTextContent(/Selection kept · 1 item/);
    expect(screen.getByTestId('sprint-conflict-selection')).toHaveTextContent(/TES-1 Release checklist/);
    expect(screen.getByTestId('view-conflicting-sprint')).toBeOnTheScreen();
    expect(callBody(fetchMock, 2).variables.input).toEqual({ sprintId: PLANNED_ID, taskIds: [TASK_ID] });
    expect(screen.queryByText('Tasks added to the sprint.')).not.toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('view-conflicting-sprint'));
    await waitFor(() => expect(router).toHavePathname(`/sprints/${BOARD_ID}/detail`));
    expect(await screen.findByTestId('sprint-status')).toHaveTextContent(/Sprint 4 · ACTIVE/);
  });

  it('does not close when the confirmation screen is cancelled', async () => {
    const fetchMock = mockFetch(workspaceResponse([sprint('ACTIVE')]), workspaceResponse([sprint('ACTIVE')]));
    const router = await renderRouter({
      'sprints/[boardId]/close': CloseSprintScreen,
      'sprints/[boardId]/index': SprintListScreen,
    }, { initialUrl: `/sprints/${BOARD_ID}/close?sprintId=${ACTIVE_ID}` });
    await screen.findByTestId('confirm-close-sprint');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByTestId('cancel-close-sprint'));
    await waitFor(() => expect(router).toHavePathname(`/sprints/${BOARD_ID}`));
    expect(fetchMock.mock.calls.some(([, init]) => ((JSON.parse((init as RequestInit).body as string).query as string) ?? '').includes('mutation CloseSprint'))).toBe(false);
  });

  it('shows the close result returned by the backend, including cancelled work as unfinished', async () => {
    const result = {
      id: ACTIVE_ID,
      name: 'Sprint 4',
      status: 'CLOSED',
      closedAt: '2026-12-20T16:42:10Z',
      finishedTasks: [{ id: TASK_ID, readableId: 'TES-1', title: 'Release checklist', status: 'DONE' }],
      unfinishedTasks: [{ id: 'task-2', readableId: 'TES-2', title: 'Cancelled task', status: 'CANCELLED', sprintId: null }],
    };
    const fetchMock = mockFetch(
      workspaceResponse([sprint('ACTIVE')]),
      { body: { data: { closeSprint: result } } },
      workspaceResponse([sprint('CLOSED')]),
    );
    await renderSprints(`/sprints/${BOARD_ID}/close?sprintId=${ACTIVE_ID}`, { 'sprints/[boardId]/close': CloseSprintScreen });
    await fireEvent.press(await screen.findByTestId('confirm-close-sprint'));

    expect(await screen.findByTestId('closed-sprint-result')).toBeOnTheScreen();
    expect(screen.getByText('TES-1 Release checklist · Done')).toBeOnTheScreen();
    expect(screen.getByText('TES-2 Cancelled task · Cancelled')).toBeOnTheScreen();
    expect(callBody(fetchMock, 1).variables.input).toEqual({ sprintId: ACTIVE_ID });
  });
});
