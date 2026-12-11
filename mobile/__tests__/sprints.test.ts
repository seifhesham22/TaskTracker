import {
  addTasksToSprintRequest,
  closeSprintRequest,
  createSprintRequest,
  deleteSprintRequest,
  removeTasksFromSprintRequest,
  sprintWorkspaceRequest,
  startSprintRequest,
} from '../src/api/sprints';
import { sprintBacklogRequest } from '../src/api/backlog';
import { sprintCompletionCounts, sprintDateRange, validateSprintDuration, validateSprintName } from '../src/domain/sprints';
import { API_URL, BOARD_ID, gqlError, mockFetch } from '../test-utils/fakeBackend';

const PROJECT_ID = '01a18766-48a1-7b2e-9c3f-5d6e7f809a1b';
const SPRINT_ID = '01a18766-48b5-7fb8-a04c-13e1bf648d01';
const TASK_ID = '01a18766-8315-7c9c-90fd-5657de973481';
const callBody = (fetchMock: jest.Mock, index = 0) => JSON.parse((fetchMock.mock.calls[index][1] as RequestInit).body as string);

beforeEach(() => {
  process.env.EXPO_PUBLIC_API_URL = API_URL;
});

describe('sprint input and display rules', () => {
  it('trims and validates sprint names against the backend length rules', () => {
    expect(validateSprintName('  Sprint 3  ')).toBeNull();
    expect(validateSprintName('   ')).toBe('Enter a sprint name.');
    expect(validateSprintName('x'.repeat(100))).toBeNull();
    expect(validateSprintName('x'.repeat(101))).toBe('Sprint names can be up to 100 characters.');
  });

  it.each(['1', '7', '14', '21', '28', '30'])('accepts duration %s days', (duration) => {
    expect(validateSprintDuration(duration)).toBeNull();
  });

  it.each(['', '0', '-1', '1.5', '31', 'abc'])('rejects invalid duration %s', (duration) => {
    expect(validateSprintDuration(duration)).toBe('Enter a whole number from 1 to 30.');
  });

  it('formats saved ISO calendar dates without shifting them to the device timezone', () => {
    expect(sprintDateRange('2026-12-07T00:00:00Z', '2026-12-20T00:00:00Z')).toBe('7–20 Dec 2026');
  });

  it('counts only Done column tasks as finished, including Cancelled as unfinished', () => {
    expect(sprintCompletionCounts([
      { id: '1', readableId: 'TES-1', title: 'Done', status: 'DONE', storyPoints: null, sprintId: SPRINT_ID, column: { category: 'DONE' } },
      { id: '2', readableId: 'TES-2', title: 'Cancelled', status: 'CANCELLED', storyPoints: 3, sprintId: SPRINT_ID, column: { category: 'CANCELLED' } },
      { id: '3', readableId: 'TES-3', title: 'In progress', status: 'IN_PROGRESS', storyPoints: 5, sprintId: SPRINT_ID, column: { category: 'IN_PROGRESS' } },
    ])).toEqual({ finished: 1, unfinished: 2 });
  });
});

describe('sprint GraphQL requests', () => {
  it('loads sprints for the requested board and role/archive data for its project', async () => {
    const fetchMock = mockFetch({ body: { data: {
      board: { id: BOARD_ID, projectId: PROJECT_ID, name: 'Board', sprints: [] },
      activeProjects: [{ id: PROJECT_ID, name: 'Project', role: 'OWNER', isArchived: false, boards: [{ id: BOARD_ID }] }],
      archivedProjects: [],
    } } });
    const workspace = await sprintWorkspaceRequest(BOARD_ID);
    const request = callBody(fetchMock);
    expect(request.variables).toEqual({ boardId: BOARD_ID });
    expect(request.query).toContain('sprints');
    expect(request.query).toContain('finishedTasks');
    expect(request.query).toContain('unfinishedTasks');
    expect(request.query).toContain('archivedProjects: projects(archived: true)');
    expect(workspace.project.role).toBe('OWNER');
  });

  it('uses the server duration contract without custom dates when creating', async () => {
    const fetchMock = mockFetch({ body: { data: { createSprint: { id: SPRINT_ID, name: 'Sprint 3', status: 'PLANNED', startDate: null, endDate: null } } } });
    await createSprintRequest({ boardId: BOARD_ID, name: 'Sprint 3', durationDays: 14 });
    expect(callBody(fetchMock).variables.input).toEqual({ boardId: BOARD_ID, name: 'Sprint 3', durationDays: 14 });
    expect(callBody(fetchMock).variables.input).not.toHaveProperty('startDate');
    expect(callBody(fetchMock).variables.input).not.toHaveProperty('endDate');
  });

  it('plans tasks from the backlog using the documented board and null-sprint filter with pagination', async () => {
    const fetchMock = mockFetch({ body: { data: { backlog: {
      items: [{ id: TASK_ID, readableId: 'TES-1', title: 'Task', status: 'BACKLOG', priority: null, storyPoints: null, boardId: BOARD_ID, column: { name: 'Backlog' } }],
      totalCount: 21, page: 2, pageSize: 20, totalPages: 2, hasNextPage: false, hasPreviousPage: true,
    } } } });
    await sprintBacklogRequest(PROJECT_ID, BOARD_ID, 2);
    expect(callBody(fetchMock).variables).toEqual({
      projectId: PROJECT_ID,
      page: 2,
      pageSize: 20,
      where: { boardId: { eq: BOARD_ID }, sprintId: { eq: null } },
    });
  });

  it('adds and removes only the selected task IDs and returns the saved sprint task list', async () => {
    const savedTask = { id: TASK_ID, readableId: 'TES-1', title: 'Task', status: 'BACKLOG', storyPoints: null, sprintId: SPRINT_ID, column: { category: 'BACKLOG' } };
    const fetchMock = mockFetch(
      { body: { data: { addTasksToSprint: { id: SPRINT_ID, totalStoryPoints: 0, tasks: [savedTask] } } } },
      { body: { data: { removeTasksFromSprint: { id: SPRINT_ID, totalStoryPoints: 0, tasks: [] } } } },
    );
    const added = await addTasksToSprintRequest(SPRINT_ID, [TASK_ID]);
    const removed = await removeTasksFromSprintRequest(SPRINT_ID, [TASK_ID]);
    expect(callBody(fetchMock, 0).variables.input).toEqual({ sprintId: SPRINT_ID, taskIds: [TASK_ID] });
    expect(callBody(fetchMock, 1).variables.input).toEqual({ sprintId: SPRINT_ID, taskIds: [TASK_ID] });
    expect(callBody(fetchMock, 0).query).toContain('tasks { id readableId title status storyPoints sprintId column { category } }');
    expect(added.tasks).toEqual([savedTask]);
    expect(removed.tasks).toEqual([]);
  });

  it('deletes only planned or active sprints through the backend deletion result', async () => {
    const fetchMock = mockFetch({ body: { data: { deleteSprint: {
      deletedSprintId: SPRINT_ID,
      tasksMovedToBacklog: [{ id: TASK_ID, readableId: 'TES-1', title: 'Task', sprintId: null }],
    } } } });
    await expect(deleteSprintRequest(SPRINT_ID)).resolves.toMatchObject({
      deletedSprintId: SPRINT_ID,
      tasksMovedToBacklog: [{ id: TASK_ID, sprintId: null }],
    });
    expect(callBody(fetchMock).variables.input).toEqual({ sprintId: SPRINT_ID });
  });

  it('starts by sprint ID and displays the dates returned by the backend', async () => {
    const fetchMock = mockFetch({ body: { data: { startSprint: {
      id: SPRINT_ID, name: 'Sprint 3', status: 'ACTIVE', startDate: '2026-12-07T00:00:00Z', endDate: '2026-12-20T00:00:00Z',
    } } } });
    const started = await startSprintRequest(SPRINT_ID);
    expect(callBody(fetchMock).variables.input).toEqual({ sprintId: SPRINT_ID });
    expect(sprintDateRange(started.startDate, started.endDate)).toBe('7–20 Dec 2026');
  });

  it('returns the saved close result and surfaces backend validation errors', async () => {
    const result = {
      id: SPRINT_ID,
      name: 'Sprint 3',
      status: 'CLOSED',
      closedAt: '2026-12-20T16:42:10Z',
      finishedTasks: [{ id: TASK_ID, readableId: 'TES-1', title: 'Done task', status: 'DONE' }],
      unfinishedTasks: [{ id: 'task-2', readableId: 'TES-2', title: 'Open task', status: 'IN_PROGRESS', sprintId: null }],
    };
    const fetchMock = mockFetch({ body: { data: { closeSprint: result } } });
    await expect(closeSprintRequest(SPRINT_ID)).resolves.toEqual(result);
    expect(callBody(fetchMock).variables.input).toEqual({ sprintId: SPRINT_ID });

    mockFetch({ body: gqlError('BAD_USER_INPUT', "A sprint named 'Sprint 3' already exists on this board.") });
    await expect(createSprintRequest({ boardId: BOARD_ID, name: 'Sprint 3', durationDays: 14 })).rejects.toThrow('already exists');
  });
});
