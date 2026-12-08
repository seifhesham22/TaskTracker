import { fireEvent, screen, waitFor, within } from 'expo-router/testing-library';
import { AccessibilityInfo } from 'react-native';

import type { ProjectNode, TaskNode } from '../src/api/boards';
import { DELETE_SUBTASK_MUTATION, MOVE_TASK_MUTATION, TASKS_WHERE_QUERY, UPDATE_TASK_MUTATION } from '../src/api/tasks';
import { setSession } from '../src/auth/session';
import { SESSION_EXPIRED } from '../src/domain/authErrors';
import {
  DELETE_READER_VIEW,
  EDIT_SUBTASK_SAVE_FAILED,
  EDIT_SUBTASK_TITLE_REQUIRED,
  EDIT_SUBTASK_TITLE_TOO_LONG,
  NOT_A_SUBTASK,
  SUBTASK_DELETED,
  SUBTASK_SAVED,
  deleteFailedMessage,
  parseNamedChildren,
  toDeleteSubtaskFailure,
} from '../src/domain/subtask';
import { SCHEDULE_READER_VIEW } from '../src/domain/taskSchedule';
import { GraphQLResponseError, NetworkError } from '../src/api/graphql';
import {
  API_URL,
  BOARD_ID,
  COLUMNS,
  PROJECTS,
  PROJECT_MEMBERS,
  type FakeResponse,
  boardResponse,
  gqlError,
  projectsResponse,
  taskNode,
} from '../test-utils/fakeBackend';
import { meResponse, renderApp, storedSession } from '../test-utils/renderApp';
import { resetSecureStore } from '../test-utils/secureStoreMock';

jest.mock('expo-secure-store', () => require('../test-utils/secureStoreMock'));
jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: () => null,
  DateTimePickerAndroid: { open: jest.fn() },
}));

// ---------------------------------------------------------------------------------------------
// Fixtures: TES-24 with two subtasks, as in the design.

const id = (n: number) => `01a18766-8315-7c9c-90fd-5657de9734${String(n).padStart(2, '0')}`;
const PARENT_ID = id(24);
const REVIEW_ID = id(25);
const GUIDE_ID = id(26);
const TOP_ID = id(30);
const MINA = PROJECT_MEMBERS[1];

const inColumn = (index: number) => ({
  columnId: COLUMNS[index].id,
  status: COLUMNS[index].category,
  column: { id: COLUMNS[index].id, name: COLUMNS[index].name, category: COLUMNS[index].category },
});

const node = (n: number, title: string, column: number, overrides: Partial<TaskNode> = {}) =>
  taskNode({
    id: id(n),
    number: n,
    readableId: `TES-${n}`,
    title,
    description: null,
    priority: null,
    dueDate: null,
    assignees: [],
    parentTaskId: null,
    ...inColumn(column),
    ...overrides,
  });

const parent = () => node(24, 'Prepare launch checklist', 2);
const review = (column = 1) =>
  node(25, 'Review permissions', column, {
    parentTaskId: PARENT_ID,
    description: 'Confirm access before the release.',
    assignees: [{ id: MINA.userId, userName: MINA.userName }],
  });
const guide = (column = 1) => node(26, 'Update guide', column, { parentTaskId: PARENT_ID });
const topLevel = () => node(30, 'Unrelated top-level task', 0);

// ---------------------------------------------------------------------------------------------
// A small backend with the documented rules of updateTask and deleteSubtask, so every list shown
// after a change is what a fresh read returns, never something the app kept by itself.

type Sent = {
  query: string;
  variables: {
    input?: Record<string, unknown>;
    boardId?: string;
    where?: { boardId?: { in: string[] }; parentTaskId?: { eq: string } };
  };
};
type Answer = FakeResponse | (() => Promise<FakeResponse>);

const ok = (data: unknown): FakeResponse => ({ body: { data } });

/** A second board of the same project, for a parent and subtasks on different boards. */
const BOARD2_ID = '01a18766-48b5-7fb8-a04c-13e1bf648d02';
const sameId = (a: string | null | undefined, b: string) => !!a && a.toLowerCase() === b.toLowerCase();

function fakeServer(initial: TaskNode[], role = 'WRITER', boards: string[] = [BOARD_ID]) {
  const server = {
    tasks: initial.map((t) => ({ ...t })),
    role,
    /** Answers that replace the backend's for the next call of an operation, in order. */
    next: {} as Record<string, Answer[]>,
    sent: [] as Sent[],
    /** While set, every board read waits for it, wherever it comes from. */
    readGate: null as Promise<void> | null,
  };

  const find = (taskId: unknown) =>
    server.tasks.find((t) => typeof taskId === 'string' && t.id.toLowerCase() === taskId.toLowerCase());

  const answer = (op: string, variables: Sent['variables']): FakeResponse => {
    const input = variables.input ?? {};
    switch (op) {
      case 'Me':
        return meResponse();
      case 'Projects':
        return projectsResponse([
          {
            ...PROJECTS[1],
            role: server.role,
            boards: boards.map((b, i) => ({ id: b, name: i === 0 ? 'Test Board' : `Board ${i + 1}` })),
          } as ProjectNode,
        ]);
      case 'BoardWithTasks': {
        const boardId = variables.boardId ?? BOARD_ID;
        const response = boardResponse(server.tasks.filter((t) => sameId(t.boardId, boardId)).map((t) => ({ ...t })));
        const body = response.body as { data: { board: { id: string; name: string } } };
        body.data.board = { ...body.data.board, id: boardId, name: sameId(boardId, BOARD_ID) ? 'Test Board' : 'Board 2' };
        return response;
      }
      case 'TasksWhere': {
        // The `tasks` query without a boardId, with the documented boardId / parentTaskId filters.
        const where = variables.where ?? {};
        const matching = server.tasks.filter(
          (t) =>
            (!where.boardId || where.boardId.in.some((b) => sameId(t.boardId, b))) &&
            (!where.parentTaskId || sameId(t.parentTaskId, where.parentTaskId.eq)),
        );
        return ok({ tasks: matching.map((t) => ({ ...t })) });
      }
      case 'UpdateTask': {
        const task = find(input.taskId);
        if (!task) return { body: gqlError('NOT_FOUND', `Task '${String(input.taskId)}' was not found.`) };
        if ('parentTaskId' in input) return { body: gqlError(undefined, 'The field `parentTaskId` does not exist.') };
        const { taskId: _ignored, ...changes } = input;
        Object.assign(task, changes);
        return ok({ updateTask: { ...task } });
      }
      case 'DeleteSubtask': {
        const task = find(input.taskId);
        if (!task) return { body: gqlError('NOT_FOUND', `Task '${String(input.taskId)}' was not found.`) };
        if (!task.parentTaskId) {
          return { body: gqlError('BAD_USER_INPUT', `${task.readableId} is not a subtask. Only subtasks can be deleted.`) };
        }
        const own = server.tasks.filter((t) => t.parentTaskId === task.id);
        if (own.length > 0) {
          const list = own.map((t) => `${t.readableId} (${t.title})`).join(', ');
          const which = own.length === 1 ? 'a subtask' : `${own.length} subtasks`;
          return {
            body: gqlError('BAD_USER_INPUT', `${task.readableId} has ${which} of its own: ${list}. Delete ${own.length === 1 ? 'it' : 'them'} first.`),
          };
        }
        server.tasks = server.tasks.filter((t) => t !== task);
        return ok({ deleteSubtask: { deletedTaskId: task.id, parentTask: { ...find(task.parentTaskId)! } } });
      }
      case 'MoveTask': {
        const task = find(input.taskId)!;
        const column = COLUMNS.find((c) => c.id === input.columnId)!;
        const open = server.tasks.filter((t) => t.parentTaskId === task.id && t.status !== 'DONE');
        if (column.category === 'DONE' && open.length > 0) {
          return {
            body: {
              data: null,
              errors: [
                {
                  message: `${task.readableId} can't be completed while subtasks are not done.`,
                  extensions: {
                    code: 'BAD_USER_INPUT',
                    incompleteSubtasks: open.map((t) => ({ id: t.id, readableId: t.readableId, title: t.title })),
                  },
                },
              ],
            },
          };
        }
        Object.assign(task, {
          columnId: column.id,
          status: column.category,
          column: { id: column.id, name: column.name, category: column.category },
        });
        return ok({ moveTask: { ...task } });
      }
      default:
        throw new Error(`fakeServer: unexpected operation ${op}`);
    }
  };

  const fetchMock = jest.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as Sent;
    server.sent.push(body);
    const op = /(?:query|mutation)\s+(\w+)/.exec(body.query)?.[1] ?? '';
    if (op === 'BoardWithTasks' && server.readGate) await server.readGate;
    const queued = server.next[op]?.shift();
    const response = queued
      ? typeof queued === 'function'
        ? await queued()
        : queued
      : answer(op, body.variables ?? {});
    if (response === 'network-error') throw new TypeError('Network request failed');
    const status = response.status ?? 200;
    return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(response.body) };
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return server;
}

const calls = (server: ReturnType<typeof fakeServer>, query: string) => server.sent.filter((b) => b.query === query);
const reads = (server: ReturnType<typeof fakeServer>) => server.sent.filter((b) => b.query.includes('BoardWithTasks')).length;

// ---------------------------------------------------------------------------------------------
// Navigation helpers.

const hidden = { includeHiddenElements: true };
const parentUrl = `/tasks/${PARENT_ID}?boardId=${BOARD_ID}`;

async function openParent(tasks: TaskNode[] = [parent(), review(), guide(), topLevel()], role = 'WRITER') {
  resetSecureStore(storedSession());
  const server = fakeServer(tasks, role);
  const router = await renderApp(parentUrl);
  await screen.findByTestId('subtasks');
  return { server, router };
}

async function openUrl(url: string, tasks: TaskNode[], role = 'WRITER', boards?: string[]) {
  resetSecureStore(storedSession());
  const server = fakeServer(tasks, role, boards);
  const router = await renderApp(url);
  return { server, router };
}

/** Parent → its subtask → Edit subtask. */
async function openEditSubtask(subtaskId = REVIEW_ID, tasks?: TaskNode[]) {
  const opened = await openParent(tasks);
  await fireEvent.press(await screen.findByTestId(`subtask-${subtaskId}`));
  await waitFor(() => expect(opened.router).toHavePathname(`/tasks/${subtaskId}`));
  await fireEvent.press(await screen.findByRole('button', { name: 'Edit subtask' }));
  await screen.findByTestId('edit-task-screen');
  return opened;
}

/** … then Delete subtask on Edit subtask. */
async function openDeleteSubtask(subtaskId = REVIEW_ID, tasks?: TaskNode[]) {
  const opened = await openEditSubtask(subtaskId, tasks);
  await fireEvent.press(screen.getByTestId('delete-subtask-button'));
  await screen.findByTestId('delete-subtask-screen');
  return opened;
}

const subtaskLabels = () =>
  within(screen.getByTestId('subtasks'))
    .queryAllByRole('button')
    .map((b) => b.props.accessibilityLabel as string);

beforeEach(() => {
  process.env.EXPO_PUBLIC_API_URL = API_URL;
  setSession(null);
});

// =============================================================================================

describe('Edit subtask', () => {
  it('opens from the parent’s subtask with the subtask’s parent, status and assignee, and Delete subtask', async () => {
    const { router, server } = await openEditSubtask();

    expect(router).toHavePathname(`/tasks/${REVIEW_ID}/edit`);
    expect(screen.getByRole('header', { name: 'Edit subtask' })).toBeOnTheScreen();
    expect(screen.getByTestId('subtask-parent')).toHaveTextContent('TES-25 · Parent: TES-24');
    expect(screen.getByTestId('subtask-parent-title')).toHaveTextContent('Prepare launch checklist');
    expect(screen.getByText('Title * · Maximum 200 characters')).toBeOnTheScreen();
    expect(screen.getByTestId('title-input').props.value).toBe('Review permissions');
    expect(screen.getByTestId('description-input').props.value).toBe('Confirm access before the release.');
    expect(screen.getByTestId('subtask-status-line')).toHaveTextContent(new RegExp(`^Status: To do · Assignee: .*${MINA.userName}$`));
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Delete subtask' })).toBeOnTheScreen();
    // There is no way to pick another parent.
    expect(screen.queryByText(/parent task \*/i)).not.toBeOnTheScreen();
    expect(calls(server, UPDATE_TASK_MUTATION)).toHaveLength(0);
  });

  it('saves the title with updateTask for this subtask only, and lists it under the same parent from a fresh read', async () => {
    const { router, server } = await openEditSubtask();

    await fireEvent.changeText(screen.getByTestId('title-input'), '  Check release permissions  ');
    await fireEvent.press(screen.getByTestId('save-button'));

    expect(await screen.findByText(SUBTASK_SAVED)).toBeOnTheScreen();
    await waitFor(() => expect(router).toHavePathname(`/tasks/${PARENT_ID}`));
    await waitFor(() =>
      expect(subtaskLabels()).toEqual(['Open subtask TES-25, Check release permissions. To do · U1 · user1@local.test', 'Open subtask TES-26, Update guide. To do · Unassigned']),
    );
    expect(screen.getByTestId('task-title')).toHaveTextContent('Prepare launch checklist');

    const [update] = calls(server, UPDATE_TASK_MUTATION);
    expect(update.variables.input).toEqual({ taskId: REVIEW_ID, title: 'Check release permissions' });
    expect(update.variables.input).not.toHaveProperty('parentTaskId');
    // The backend still has it under TES-24, and the list was read after the save.
    expect(server.tasks.find((t) => t.id === REVIEW_ID)?.parentTaskId).toBe(PARENT_ID);
    const saveIndex = server.sent.findIndex((b) => b.query === UPDATE_TASK_MUTATION);
    expect(server.sent.slice(saveIndex + 1).some((b) => b.query.includes('BoardWithTasks'))).toBe(true);
    // The subtask's own screens closed: the parent is the screen it returned to, not a copy.
    expect(screen.queryByTestId('edit-task-screen', hidden)).not.toBeOnTheScreen();
    expect(screen.queryAllByTestId('task-details-screen', hidden)).toHaveLength(1);
  });

  it('saves the description and priority, sending only what changed', async () => {
    const { server } = await openEditSubtask();

    await fireEvent.changeText(screen.getByTestId('description-input'), 'Check every role.');
    await fireEvent.press(screen.getByTestId('priority-select'));
    await fireEvent.press(within(screen.getByTestId('priority-sheet')).getByRole('button', { name: 'High' }));
    await fireEvent.press(screen.getByTestId('save-button'));

    expect(await screen.findByText(SUBTASK_SAVED)).toBeOnTheScreen();
    expect(calls(server, UPDATE_TASK_MUTATION)[0].variables.input).toEqual({
      taskId: REVIEW_ID,
      description: 'Check every role.',
      priority: 'HIGH',
    });
    await fireEvent.press(await screen.findByTestId(`subtask-${REVIEW_ID}`));
    expect(await screen.findByTestId('task-priority')).toHaveTextContent('Priority: High');
    expect(screen.getByTestId('task-description')).toHaveTextContent('Check every role.');
    expect(screen.getByTestId('parent-link')).toHaveTextContent('Subtask of TES-24 · Prepare launch checklist');
  });

  it('Cancel without changes goes back at once and saves nothing', async () => {
    const { router, server } = await openEditSubtask();

    await fireEvent.press(screen.getByTestId('cancel-button'));

    await waitFor(() => expect(router).toHavePathname(`/tasks/${REVIEW_ID}`));
    expect(calls(server, UPDATE_TASK_MUTATION)).toHaveLength(0);
  });

  it('Cancel with changes asks first; Keep editing keeps them, Discard changes saves nothing', async () => {
    const { router, server } = await openEditSubtask();
    await fireEvent.changeText(screen.getByTestId('title-input'), 'Not wanted');

    await fireEvent.press(screen.getByTestId('cancel-button'));
    const dialog = await screen.findByTestId('discard-dialog');
    expect(within(dialog).getByText('Discard your changes?')).toBeOnTheScreen();
    expect(within(dialog).getByText('Your saved subtask will stay the same.')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('keep-editing'));
    expect(screen.getByTestId('title-input').props.value).toBe('Not wanted');

    await fireEvent.press(screen.getByTestId('cancel-button'));
    await fireEvent.press(await screen.findByTestId('discard-changes'));
    await waitFor(() => expect(router).toHavePathname(`/tasks/${REVIEW_ID}`));
    expect(await screen.findByTestId('task-title')).toHaveTextContent('Review permissions');
    expect(calls(server, UPDATE_TASK_MUTATION)).toHaveLength(0);
  });

  it('checks the title before sending: empty and over 200 characters', async () => {
    const { server } = await openEditSubtask();

    await fireEvent.changeText(screen.getByTestId('title-input'), '   ');
    await fireEvent.press(screen.getByTestId('save-button'));
    expect(screen.getByTestId('title-error')).toHaveTextContent(EDIT_SUBTASK_TITLE_REQUIRED);

    await fireEvent.changeText(screen.getByTestId('title-input'), 'x'.repeat(201));
    expect(screen.getByTestId('title-error')).toHaveTextContent(EDIT_SUBTASK_TITLE_TOO_LONG);
    await fireEvent.press(screen.getByTestId('save-button'));
    expect(screen.getByTestId('title-input').props.value).toBe('x'.repeat(201));
    expect(calls(server, UPDATE_TASK_MUTATION)).toHaveLength(0);
  });

  it('shows the backend’s validation refusal at the title', async () => {
    const { server, router } = await openEditSubtask();
    server.next.UpdateTask = [{ body: gqlError('BAD_USER_INPUT', 'Title cannot be longer than 200 characters.') }];

    await fireEvent.changeText(screen.getByTestId('title-input'), 'Check release permissions');
    await fireEvent.press(screen.getByTestId('save-button'));

    expect(await screen.findByTestId('title-error')).toHaveTextContent(EDIT_SUBTASK_TITLE_TOO_LONG);
    expect(router).toHavePathname(`/tasks/${REVIEW_ID}/edit`);
    expect(server.tasks.find((t) => t.id === REVIEW_ID)?.title).toBe('Review permissions');
  });

  it.each([
    ['no connection', 'network-error' as FakeResponse, EDIT_SUBTASK_SAVE_FAILED],
    ['a server failure', { status: 500, body: { errors: [{ message: 'Unexpected Execution Error' }] } } as FakeResponse, EDIT_SUBTASK_SAVE_FAILED],
    [
      'an archived project',
      { body: gqlError('PROJECT_ARCHIVED', "Project 'Test Project' is archived, so it can't change. The owner can restore it to make changes again.") } as FakeResponse,
      "Project 'Test Project' is archived, so it can't change. The owner can restore it to make changes again.",
    ],
    [
      'a Reader refusal',
      { body: gqlError('AUTH_NOT_AUTHORIZED', 'Only writers and owners of the project can edit tasks.') } as FakeResponse,
      'Only writers and owners of the project can edit tasks.',
    ],
  ])('keeps the changes and says why after %s', async (_, failure, message) => {
    const { server, router } = await openEditSubtask();
    server.next.UpdateTask = [failure];

    await fireEvent.changeText(screen.getByTestId('title-input'), 'Check release permissions');
    await fireEvent.press(screen.getByTestId('save-button'));

    expect(await screen.findByTestId('form-error')).toHaveTextContent(message);
    expect(router).toHavePathname(`/tasks/${REVIEW_ID}/edit`);
    expect(screen.getByTestId('title-input').props.value).toBe('Check release permissions');
    expect(screen.getByTestId('save-button')).toBeEnabled();
    expect(screen.queryByText(SUBTASK_SAVED)).not.toBeOnTheScreen();
  });

  it('shows “Saving…” and sends one update however often Save is tapped', async () => {
    const { server } = await openEditSubtask();
    let release!: () => void;
    server.next.UpdateTask = [
      () => new Promise<FakeResponse>((resolve) => (release = () => resolve(ok({ updateTask: { ...review(), title: 'Check' } })))),
    ];

    await fireEvent.changeText(screen.getByTestId('title-input'), 'Check');
    await fireEvent.press(screen.getByTestId('save-button'));
    await fireEvent.press(screen.getByTestId('save-button'));

    expect(screen.getByText('Saving…')).toBeOnTheScreen();
    expect(screen.getByTestId('cancel-button')).toBeDisabled();
    expect(screen.getByTestId('delete-subtask-button')).toBeDisabled();
    expect(calls(server, UPDATE_TASK_MUTATION)).toHaveLength(1);
    release();
    expect(await screen.findByText(SUBTASK_SAVED)).toBeOnTheScreen();
  });

  it('a normal task keeps Edit task, with no parent and no Delete subtask', async () => {
    const { router } = await openUrl(`/tasks/${TOP_ID}?boardId=${BOARD_ID}`, [parent(), review(), guide(), topLevel()]);

    await fireEvent.press(await screen.findByRole('button', { name: 'Edit task' }));
    await waitFor(() => expect(router).toHavePathname(`/tasks/${TOP_ID}/edit`));
    expect(await screen.findByRole('header', { name: 'Edit task' })).toBeOnTheScreen();
    expect(screen.queryByTestId('subtask-parent')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('delete-subtask-button')).not.toBeOnTheScreen();
  });
});

describe('Reader', () => {
  it('sees the parent’s subtasks with the reader note, and a subtask without Edit subtask', async () => {
    const { router, server } = await openParent(undefined, 'READER');

    expect(subtaskLabels()).toEqual(['Open subtask TES-25, Review permissions. To do · U1 · user1@local.test', 'Open subtask TES-26, Update guide. To do · Unassigned']);
    expect(screen.getByTestId('reader-note')).toHaveTextContent(SCHEDULE_READER_VIEW);

    await fireEvent.press(screen.getByTestId(`subtask-${REVIEW_ID}`));
    await waitFor(() => expect(router).toHavePathname(`/tasks/${REVIEW_ID}`));
    expect(await screen.findByTestId('task-title')).toHaveTextContent('Review permissions');
    expect(screen.queryByRole('button', { name: 'Edit subtask' })).not.toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Delete subtask' })).not.toBeOnTheScreen();
    expect(calls(server, UPDATE_TASK_MUTATION)).toHaveLength(0);
    expect(calls(server, DELETE_SUBTASK_MUTATION)).toHaveLength(0);
  });

  it('opening Edit subtask or Delete subtask by link shows the subtask read-only and sends nothing', async () => {
    const tasks = [parent(), review(), guide()];
    const { server } = await openUrl(`/tasks/${REVIEW_ID}/edit?boardId=${BOARD_ID}`, tasks, 'READER');

    expect(await screen.findByTestId('subtask-reader-view')).toBeOnTheScreen();
    expect(screen.getByTestId('reader-note')).toHaveTextContent(SCHEDULE_READER_VIEW);
    expect(screen.queryByTestId('title-input')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('save-button')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('delete-subtask-button')).not.toBeOnTheScreen();

    await openUrl(`/tasks/${REVIEW_ID}/delete?boardId=${BOARD_ID}`, tasks, 'READER');
    expect(await screen.findByTestId('reader-note')).toHaveTextContent(DELETE_READER_VIEW);
    expect(screen.queryByTestId('confirm-delete-subtask')).not.toBeOnTheScreen();
    expect(calls(server, UPDATE_TASK_MUTATION)).toHaveLength(0);
    expect(calls(server, DELETE_SUBTASK_MUTATION)).toHaveLength(0);
  });
});

describe('Delete subtask', () => {
  it('asks first, naming the subtask and its parent; nothing is sent', async () => {
    const { router, server } = await openDeleteSubtask();

    expect(router).toHavePathname(`/tasks/${REVIEW_ID}/delete`);
    expect(screen.getByRole('header', { name: 'Delete this subtask?' })).toBeOnTheScreen();
    expect(screen.getByTestId('delete-subtask-name')).toHaveTextContent('TES-25 · Review permissions');
    expect(
      screen.getByText('This removes TES-25 from the child list of TES-24. Your parent task and other subtasks will stay.'),
    ).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Delete subtask' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Keep subtask' })).toBeOnTheScreen();
    expect(calls(server, DELETE_SUBTASK_MUTATION)).toHaveLength(0);
  });

  it('Keep subtask and the close button go back without deleting anything', async () => {
    const { router, server } = await openDeleteSubtask();

    await fireEvent.press(screen.getByTestId('keep-subtask'));
    await waitFor(() => expect(router).toHavePathname(`/tasks/${REVIEW_ID}/edit`));

    await fireEvent.press(await screen.findByTestId('delete-subtask-button'));
    await screen.findByTestId('delete-subtask-screen');
    await fireEvent.press(screen.getByTestId('close-button'));
    await waitFor(() => expect(router).toHavePathname(`/tasks/${REVIEW_ID}/edit`));

    expect(calls(server, DELETE_SUBTASK_MUTATION)).toHaveLength(0);
    expect(server.tasks.map((t) => t.readableId)).toEqual(['TES-24', 'TES-25', 'TES-26', 'TES-30']);
  });

  it('deletes only this subtask with deleteSubtask, then shows the parent and its other subtasks from a fresh read', async () => {
    const { router, server } = await openDeleteSubtask();
    const readsBefore = reads(server);

    await fireEvent.press(screen.getByTestId('confirm-delete-subtask'));

    expect(await screen.findByText(SUBTASK_DELETED)).toBeOnTheScreen();
    await waitFor(() => expect(router).toHavePathname(`/tasks/${PARENT_ID}`));
    await waitFor(() => expect(subtaskLabels()).toEqual(['Open subtask TES-26, Update guide. To do · Unassigned']));
    expect(screen.getByTestId('task-title')).toHaveTextContent('Prepare launch checklist');
    expect(screen.getByTestId('task-status')).toHaveTextContent('◐ In progress');
    expect(screen.getByTestId('subtask-progress')).toHaveTextContent('0 / 1 done');

    const deletes = calls(server, DELETE_SUBTASK_MUTATION);
    expect(deletes).toHaveLength(1);
    expect(deletes[0].variables).toEqual({ input: { taskId: REVIEW_ID } });
    // Nothing else changed on the backend, and the list was read again after the delete.
    expect(server.tasks.map((t) => t.readableId)).toEqual(['TES-24', 'TES-26', 'TES-30']);
    expect(reads(server)).toBeGreaterThan(readsBefore);
    expect(calls(server, MOVE_TASK_MUTATION)).toHaveLength(0);
    // The deleted subtask's screens are gone; going back can't reach it.
    expect(screen.queryByTestId('delete-subtask-screen', hidden)).not.toBeOnTheScreen();
    expect(screen.queryByTestId('edit-task-screen', hidden)).not.toBeOnTheScreen();
    expect(screen.queryAllByTestId('task-details-screen', hidden)).toHaveLength(1);
  });

  it('deleting the last subtask keeps the parent, unchanged and not completed', async () => {
    const { server } = await openDeleteSubtask(REVIEW_ID, [parent(), review()]);

    await fireEvent.press(screen.getByTestId('confirm-delete-subtask'));

    expect(await screen.findByText(SUBTASK_DELETED)).toBeOnTheScreen();
    await waitFor(() => expect(screen.getByText('No subtasks yet.')).toBeOnTheScreen());
    expect(screen.getByTestId('task-title')).toHaveTextContent('Prepare launch checklist');
    expect(screen.getByTestId('task-status')).toHaveTextContent('◐ In progress');
    expect(screen.getByRole('button', { name: 'Mark complete' })).toBeEnabled();
    expect(server.tasks.map((t) => t.readableId)).toEqual(['TES-24']);
    expect(calls(server, MOVE_TASK_MUTATION)).toHaveLength(0);
  });

  it('shows “Deleting…”, locks both actions and sends one request however often it is tapped', async () => {
    const { server } = await openDeleteSubtask();
    let release!: () => void;
    server.next.DeleteSubtask = [
      () =>
        new Promise<FakeResponse>((resolve) => {
          release = () => {
            server.tasks = server.tasks.filter((t) => t.id !== REVIEW_ID);
            resolve(ok({ deleteSubtask: { deletedTaskId: REVIEW_ID, parentTask: parent() } }));
          };
        }),
    ];

    await fireEvent.press(screen.getByTestId('confirm-delete-subtask'));
    await fireEvent.press(screen.getByTestId('confirm-delete-subtask'));

    expect(screen.getByText('Deleting…')).toBeOnTheScreen();
    expect(screen.getByTestId('confirm-delete-subtask')).toBeDisabled();
    expect(screen.getByTestId('keep-subtask')).toBeDisabled();
    expect(screen.getByTestId('close-button')).toBeDisabled();
    expect(calls(server, DELETE_SUBTASK_MUTATION)).toHaveLength(1);
    // Nothing is removed from the parent before the backend answers.
    expect(screen.getAllByTestId(`subtask-${REVIEW_ID}`, hidden)).toHaveLength(1);

    release();
    expect(await screen.findByText(SUBTASK_DELETED)).toBeOnTheScreen();
    expect(calls(server, DELETE_SUBTASK_MUTATION)).toHaveLength(1);
  });

  it('a subtask with subtasks of its own is refused: they are listed, and nothing is deleted or retried', async () => {
    const tasks = [
      parent(),
      review(),
      guide(),
      node(27, 'Verify release roles', 1, { parentTaskId: REVIEW_ID }),
      node(28, 'Check login access, (SSO)', 1, { parentTaskId: REVIEW_ID }),
    ];
    const { router, server } = await openDeleteSubtask(REVIEW_ID, tasks);

    await fireEvent.press(screen.getByTestId('confirm-delete-subtask'));

    expect(await screen.findByRole('header', { name: 'Cannot delete subtask' })).toBeOnTheScreen();
    expect(screen.getByText('Delete its child subtasks first. TES-25 and parent TES-24 will stay.')).toBeOnTheScreen();
    expect(screen.getByTestId('form-error')).toHaveTextContent('TES-25 has 2 subtasks of its own. Delete them first.');
    expect(screen.getByTestId('child-TES-27')).toHaveTextContent(/^TES-27 · Verify release rolesSubtask of TES-25›$/);
    expect(screen.getByTestId('child-TES-28')).toHaveTextContent(/^TES-28 · Check login access, \(SSO\)Subtask of TES-25›$/);
    expect(calls(server, DELETE_SUBTASK_MUTATION)).toHaveLength(1);
    expect(server.tasks).toHaveLength(5);
    expect(screen.queryByTestId('confirm-delete-subtask')).not.toBeOnTheScreen();

    // A child opens, to be dealt with first.
    await fireEvent.press(screen.getByTestId('child-TES-27'));
    await waitFor(() => expect(router).toHavePathname(`/tasks/${id(27)}`));
    expect(await screen.findByTestId('parent-link')).toHaveTextContent('Subtask of TES-25 · Review permissions');
    expect(calls(server, DELETE_SUBTASK_MUTATION)).toHaveLength(1);
  });

  it('View child subtasks goes back to the subtask, which lists them', async () => {
    const tasks = [parent(), review(), node(27, 'Verify release roles', 1, { parentTaskId: REVIEW_ID })];
    const { router } = await openDeleteSubtask(REVIEW_ID, tasks);
    await fireEvent.press(screen.getByTestId('confirm-delete-subtask'));
    expect(await screen.findByTestId('form-error')).toHaveTextContent('TES-25 has a subtask of its own. Delete it first.');

    await fireEvent.press(screen.getByTestId('view-child-subtasks'));

    await waitFor(() => expect(router).toHavePathname(`/tasks/${REVIEW_ID}`));
    await waitFor(() => expect(subtaskLabels()).toEqual(['Open subtask TES-27, Verify release roles. To do · Unassigned']));
  });

  it.each([
    ['AUTH_NOT_AUTHORIZED', 'Only writers and owners of the project can delete subtasks.'],
    ['PROJECT_ARCHIVED', "Project 'Test Project' is archived, so it can't change. The owner can restore it to make changes again."],
    ['BAD_USER_INPUT', 'TES-25 is not a subtask. Only subtasks can be deleted.'],
  ])('%s: says why, keeps the subtask and offers only Keep subtask', async (code, message) => {
    const { router, server } = await openDeleteSubtask();
    server.next.DeleteSubtask = [{ body: gqlError(code, message) }];

    await fireEvent.press(screen.getByTestId('confirm-delete-subtask'));

    expect(await screen.findByTestId('form-error')).toHaveTextContent(message);
    expect(screen.queryByTestId('confirm-delete-subtask')).not.toBeOnTheScreen();
    expect(screen.queryByText(SUBTASK_DELETED)).not.toBeOnTheScreen();
    expect(router).toHavePathname(`/tasks/${REVIEW_ID}/delete`);
    expect(server.tasks).toHaveLength(4);
    expect(calls(server, DELETE_SUBTASK_MUTATION)).toHaveLength(1);
  });

  it.each([
    ['no connection', 'network-error' as FakeResponse],
    ['a server failure', { status: 500, body: { errors: [{ message: 'Unexpected Execution Error' }] } } as FakeResponse],
    ['NOT_FOUND for a subtask that is still there', { body: gqlError('NOT_FOUND', `Task '${REVIEW_ID}' was not found.`) } as FakeResponse],
  ])('after %s, checks with the backend, keeps the subtask under its parent and can try again', async (_, failure) => {
    const { router, server } = await openDeleteSubtask();
    server.next.DeleteSubtask = [failure];

    await fireEvent.press(screen.getByTestId('confirm-delete-subtask'));

    expect(await screen.findByTestId('form-error')).toHaveTextContent(deleteFailedMessage('TES-24'));
    expect(screen.queryByText(SUBTASK_DELETED)).not.toBeOnTheScreen();
    expect(screen.getByTestId('keep-subtask')).toBeEnabled();
    expect(server.tasks).toHaveLength(4);

    // Tried again, it is deleted.
    await fireEvent.press(screen.getByTestId('confirm-delete-subtask'));
    expect(await screen.findByText(SUBTASK_DELETED)).toBeOnTheScreen();
    await waitFor(() => expect(router).toHavePathname(`/tasks/${PARENT_ID}`));
    await waitFor(() => expect(subtaskLabels()).toEqual(['Open subtask TES-26, Update guide. To do · Unassigned']));
  });

  it('NOT_FOUND for a subtask that is gone shows it is gone, without claiming it was deleted here', async () => {
    const { server } = await openDeleteSubtask();
    server.next.DeleteSubtask = [
      async () => {
        // Someone else deleted it first.
        server.tasks = server.tasks.filter((t) => t.id !== REVIEW_ID);
        return { body: gqlError('NOT_FOUND', `Task '${REVIEW_ID}' was not found.`) };
      },
    ];

    await fireEvent.press(screen.getByTestId('confirm-delete-subtask'));

    await waitFor(() => expect(screen.queryByTestId('delete-subtask-screen')).not.toBeOnTheScreen());
    expect(screen.queryByText(SUBTASK_DELETED)).not.toBeOnTheScreen();
    expect(screen.queryByTestId('confirm-delete-subtask')).not.toBeOnTheScreen();
    expect(server.tasks.map((t) => t.readableId)).toEqual(['TES-24', 'TES-26', 'TES-30']);
  });

  it('opened by link, with no parent screen behind it, still ends on the parent', async () => {
    const { router, server } = await openUrl(`/tasks/${REVIEW_ID}/delete?boardId=${BOARD_ID}`, [parent(), review(), guide()]);

    await fireEvent.press(await screen.findByTestId('confirm-delete-subtask'));

    expect(await screen.findByText(SUBTASK_DELETED)).toBeOnTheScreen();
    await waitFor(() => expect(router).toHavePathname(`/tasks/${PARENT_ID}`));
    await waitFor(() => expect(subtaskLabels()).toEqual(['Open subtask TES-26, Update guide. To do · Unassigned']));
    expect(screen.queryByTestId('delete-subtask-screen', hidden)).not.toBeOnTheScreen();
    expect(calls(server, DELETE_SUBTASK_MUTATION)).toHaveLength(1);
  });

  it('a task without a parent can’t be deleted here, even by link; nothing is sent', async () => {
    const { server } = await openUrl(`/tasks/${TOP_ID}/delete?boardId=${BOARD_ID}`, [parent(), review(), topLevel()]);

    expect(await screen.findByTestId('form-error')).toHaveTextContent(NOT_A_SUBTASK);
    expect(screen.queryByTestId('confirm-delete-subtask')).not.toBeOnTheScreen();
    expect(calls(server, DELETE_SUBTASK_MUTATION)).toHaveLength(0);
  });
});

describe('Parent completion (US-15) after deleting a subtask', () => {
  it('the parent can’t be completed while a subtask is open; deleted, it no longer counts, and completing stays a choice', async () => {
    // TES-25 is done, TES-26 is open.
    const { server, router } = await openParent([parent(), review(3), guide(1)]);

    await fireEvent.press(screen.getByRole('button', { name: 'Mark complete' }));
    expect(await screen.findByTestId('incomplete-count')).toHaveTextContent('1 remaining');
    expect(server.tasks.find((t) => t.id === PARENT_ID)?.status).toBe('IN_PROGRESS');

    // Delete the open one: from the refusal to the subtask, Edit subtask, Delete subtask.
    await fireEvent.press(screen.getByTestId(`incomplete-${GUIDE_ID}`));
    await waitFor(() => expect(router).toHavePathname(`/tasks/${GUIDE_ID}`));
    await fireEvent.press(await screen.findByRole('button', { name: 'Edit subtask' }));
    await fireEvent.press(await screen.findByTestId('delete-subtask-button'));
    await fireEvent.press(await screen.findByTestId('confirm-delete-subtask'));

    await waitFor(() => expect(router).toHavePathname(`/tasks/${PARENT_ID}`));
    // The refusal's list is checked against the fresh read: the deleted subtask is no longer in it.
    await waitFor(() => expect(screen.queryByTestId(`incomplete-${GUIDE_ID}`)).not.toBeOnTheScreen());
    await waitFor(() => expect(screen.getByTestId('subtask-progress')).toHaveTextContent('1 / 1 done'));
    // Deleting didn't complete the parent.
    expect(screen.getByTestId('task-status')).toHaveTextContent('◐ In progress');
    expect(calls(server, MOVE_TASK_MUTATION)).toHaveLength(1);

    await fireEvent.press(screen.getByRole('button', { name: 'Mark complete' }));
    expect(await screen.findByText('Task completed')).toBeOnTheScreen();
    expect(server.tasks.find((t) => t.id === PARENT_ID)?.status).toBe('DONE');
  });

  it('with another subtask still open, the parent is still refused after a delete', async () => {
    const { server } = await openDeleteSubtask(REVIEW_ID, [parent(), review(1), guide(1)]);

    await fireEvent.press(screen.getByTestId('confirm-delete-subtask'));
    await waitFor(() => expect(subtaskLabels()).toEqual(['Open subtask TES-26, Update guide. To do · Unassigned']));

    await fireEvent.press(screen.getByRole('button', { name: 'Mark complete' }));

    expect(await screen.findByTestId('incomplete-count')).toHaveTextContent('1 remaining');
    expect(screen.getByTestId(`incomplete-${GUIDE_ID}`)).toBeOnTheScreen();
    expect(screen.queryByTestId(`incomplete-${REVIEW_ID}`)).not.toBeOnTheScreen();
    expect(server.tasks.find((t) => t.id === PARENT_ID)?.status).toBe('IN_PROGRESS');
  });
});

describe('Screen-reader focus after saving a subtask', () => {
  /** Each focus moved, with the target's testID and accessible label at that moment. */
  let moves: { testID?: string; label?: string }[];
  let focus: jest.SpyInstance;
  beforeEach(() => {
    moves = [];
    focus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation((target, event) => {
      const props = (target as unknown as { props?: { testID?: string; accessibilityLabel?: string } })?.props;
      if (event === 'focus') moves.push({ testID: props?.testID, label: props?.accessibilityLabel });
    });
  });
  afterEach(() => focus.mockRestore());

  /** The focus moves to the Open subtask button of this subtask. */
  const focusedOn = (subtaskId: string) => moves.filter((m) => m.testID === `subtask-${subtaskId}`);

  it('moves focus to the saved subtask’s row once the parent was read again, and announces the save', async () => {
    const { server } = await openEditSubtask();
    // Every read after the save waits, to see that focus waits for the parent's fresh read.
    let releaseRead!: () => void;
    server.readGate = new Promise<void>((resolve) => (releaseRead = resolve));

    await fireEvent.changeText(screen.getByTestId('title-input'), 'Check release permissions');
    await fireEvent.press(screen.getByTestId('save-button'));

    // Announced at once; the row still shows the title read before the save, so no focus yet.
    expect(await screen.findByText(SUBTASK_SAVED)).toBeOnTheScreen();
    expect(screen.getByTestId('success-banner').props.accessibilityLiveRegion).toBe('polite');
    expect(focusedOn(REVIEW_ID)).toHaveLength(0);

    server.readGate = null;
    releaseRead();
    await waitFor(() => expect(focusedOn(REVIEW_ID)).toHaveLength(1));
    // It lands on the row as saved, whose label names the new title.
    expect(focusedOn(REVIEW_ID)[0].label).toBe(`Open subtask TES-25, Check release permissions. To do · U1 · ${MINA.userName}`);
    expect(focusedOn(GUIDE_ID)).toHaveLength(0);

    // Only once: a later read of the parent doesn't move focus again.
    await fireEvent(screen.getByTestId('task-details-screen-scroll'), 'refresh');
    await waitFor(() => expect(reads(server)).toBeGreaterThan(4));
    expect(focusedOn(REVIEW_ID)).toHaveLength(1);
  });

  it('moves focus again after a second save of the same subtask', async () => {
    const { router } = await openEditSubtask();
    await fireEvent.changeText(screen.getByTestId('title-input'), 'Check release permissions');
    await fireEvent.press(screen.getByTestId('save-button'));
    await waitFor(() => expect(focusedOn(REVIEW_ID)).toHaveLength(1));

    await fireEvent.press(screen.getByTestId(`subtask-${REVIEW_ID}`));
    await waitFor(() => expect(router).toHavePathname(`/tasks/${REVIEW_ID}`));
    await fireEvent.press(await screen.findByRole('button', { name: 'Edit subtask' }));
    await fireEvent.changeText(await screen.findByTestId('title-input'), 'Check every permission');
    await fireEvent.press(screen.getByTestId('save-button'));

    await waitFor(() => expect(router).toHavePathname(`/tasks/${PARENT_ID}`));
    // One move per save: the second lands on the row with the second title.
    await waitFor(() => expect(focusedOn(REVIEW_ID)).toHaveLength(2));
    expect(focusedOn(REVIEW_ID)[1].label).toMatch(/^Open subtask TES-25, Check every permission\./);
  });

  it('doesn’t move focus after a cancelled or failed save', async () => {
    const { server, router } = await openEditSubtask();
    server.next.UpdateTask = ['network-error'];

    await fireEvent.changeText(screen.getByTestId('title-input'), 'Check release permissions');
    await fireEvent.press(screen.getByTestId('save-button'));
    expect(await screen.findByTestId('form-error')).toHaveTextContent(EDIT_SUBTASK_SAVE_FAILED);

    await fireEvent.press(screen.getByTestId('cancel-button'));
    await fireEvent.press(await screen.findByTestId('discard-changes'));
    await waitFor(() => expect(router).toHavePathname(`/tasks/${REVIEW_ID}`));
    await fireEvent.press(await screen.findByTestId('parent-link'));
    await waitFor(() => expect(router).toHavePathname(`/tasks/${PARENT_ID}`));
    await screen.findByTestId(`subtask-${REVIEW_ID}`);

    expect(focusedOn(REVIEW_ID)).toHaveLength(0);
    expect(screen.queryByText(SUBTASK_SAVED)).not.toBeOnTheScreen();
  });
});

describe('A parent and its subtask on different boards', () => {
  // TES-24 and TES-26 are on the first board, TES-25 on the second board of the same project.
  const crossBoard = () => [parent(), review(), guide(), topLevel()].map((t) => (t.id === REVIEW_ID ? { ...t, boardId: BOARD2_ID } : t));
  const BOARDS = [BOARD_ID, BOARD2_ID];
  const boardReads = (server: ReturnType<typeof fakeServer>) =>
    server.sent.filter((b) => b.query.includes('BoardWithTasks')).map((b) => b.variables.boardId);

  it('the parent lists the subtask from the other board, and Open subtask opens it on its own board', async () => {
    const { router, server } = await openUrl(parentUrl, crossBoard(), 'WRITER', BOARDS);

    await waitFor(() =>
      expect(subtaskLabels()).toEqual([
        `Open subtask TES-25, Review permissions. To do · U1 · ${MINA.userName}`,
        'Open subtask TES-26, Update guide. To do · Unassigned',
      ]),
    );
    expect(calls(server, TASKS_WHERE_QUERY)[0].variables.where).toEqual({
      parentTaskId: { eq: PARENT_ID },
      boardId: { in: BOARDS },
    });

    await fireEvent.press(screen.getByTestId(`subtask-${REVIEW_ID}`));
    await waitFor(() => expect(router).toHaveSearchParams({ taskId: REVIEW_ID, boardId: BOARD2_ID }));
    expect(await screen.findByTestId('parent-link')).toHaveTextContent('Subtask of TES-24 · Prepare launch checklist');
  });

  it('saving from the parent returns to that parent, on its board, with the list read again', async () => {
    const { router, server } = await openUrl(parentUrl, crossBoard(), 'WRITER', BOARDS);
    await fireEvent.press(await screen.findByTestId(`subtask-${REVIEW_ID}`));
    await fireEvent.press(await screen.findByRole('button', { name: 'Edit subtask' }));
    expect(await screen.findByTestId('subtask-parent')).toHaveTextContent('TES-25 · Parent: TES-24');

    await fireEvent.changeText(screen.getByTestId('title-input'), 'Check release permissions');
    await fireEvent.press(screen.getByTestId('save-button'));

    expect(await screen.findByText(SUBTASK_SAVED)).toBeOnTheScreen();
    await waitFor(() => expect(router).toHavePathname(`/tasks/${PARENT_ID}`));
    expect(router).toHaveSearchParams(expect.objectContaining({ boardId: BOARD_ID }));
    await waitFor(() => expect(subtaskLabels()[0]).toMatch(/^Open subtask TES-25, Check release permissions\./));
    expect(screen.queryAllByTestId('task-details-screen', hidden)).toHaveLength(1);
    // Neither the subtask's board nor its parent changed.
    const saved = server.tasks.find((t) => t.id === REVIEW_ID)!;
    expect([saved.boardId, saved.parentTaskId]).toEqual([BOARD2_ID, PARENT_ID]);
    expect(calls(server, UPDATE_TASK_MUTATION)[0].variables.input).toEqual({ taskId: REVIEW_ID, title: 'Check release permissions' });
  });

  it('opened from the subtask’s own board, saving still ends on the parent’s board; Cancel stays with the subtask', async () => {
    const { router, server } = await openUrl(`/tasks/${REVIEW_ID}?boardId=${BOARD2_ID}`, crossBoard(), 'WRITER', BOARDS);

    // The parent isn't on this board: it is found on the project's other boards.
    expect(await screen.findByTestId('parent-link')).toHaveTextContent('Subtask of TES-24 · Prepare launch checklist');
    await fireEvent.press(screen.getByRole('button', { name: 'Edit subtask' }));
    await fireEvent.press(await screen.findByTestId('cancel-button'));
    await waitFor(() => expect(router).toHavePathname(`/tasks/${REVIEW_ID}`));

    await fireEvent.press(await screen.findByRole('button', { name: 'Edit subtask' }));
    await fireEvent.changeText(await screen.findByTestId('title-input'), 'Check release permissions');
    await fireEvent.press(screen.getByTestId('save-button'));

    expect(await screen.findByText(SUBTASK_SAVED)).toBeOnTheScreen();
    await waitFor(() => expect(router).toHavePathname(`/tasks/${PARENT_ID}`));
    expect(router).toHaveSearchParams(expect.objectContaining({ boardId: BOARD_ID }));
    await waitFor(() => expect(subtaskLabels()[0]).toMatch(/^Open subtask TES-25, Check release permissions\./));
    expect(boardReads(server).at(-1)).toBe(BOARD_ID);
    // The subtask's own screens closed in its place.
    expect(screen.queryByTestId('edit-task-screen', hidden)).not.toBeOnTheScreen();
    expect(screen.queryAllByTestId('task-details-screen', hidden)).toHaveLength(1);
  });

  it('deleting a subtask on another board returns to its parent, which keeps its other subtask', async () => {
    const { router, server } = await openUrl(`/tasks/${REVIEW_ID}/delete?boardId=${BOARD2_ID}`, crossBoard(), 'WRITER', BOARDS);

    expect(await screen.findByText(/from the child list of TES-24/)).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('confirm-delete-subtask'));

    expect(await screen.findByText(SUBTASK_DELETED)).toBeOnTheScreen();
    await waitFor(() => expect(router).toHavePathname(`/tasks/${PARENT_ID}`));
    await waitFor(() => expect(subtaskLabels()).toEqual(['Open subtask TES-26, Update guide. To do · Unassigned']));
    expect(calls(server, DELETE_SUBTASK_MUTATION)[0].variables).toEqual({ input: { taskId: REVIEW_ID } });
    expect(server.tasks.map((t) => t.readableId)).toEqual(['TES-24', 'TES-26', 'TES-30']);
  });

  it('a project with one board needs no extra reads', async () => {
    const { server } = await openParent();
    expect(calls(server, TASKS_WHERE_QUERY)).toHaveLength(0);
  });
});

describe('deleteSubtask errors', () => {
  const refusal = (code: string, message: string) => new GraphQLResponseError([{ message, extensions: { code } }], 200);

  it('reads the children the backend names, keeping commas and brackets in titles', () => {
    expect(parseNamedChildren('TES-8 (Write tests), TES-9 (Review (final), then ship)')).toEqual([
      { readableId: 'TES-8', title: 'Write tests' },
      { readableId: 'TES-9', title: 'Review (final), then ship' },
    ]);
    expect(
      toDeleteSubtaskFailure(refusal('BAD_USER_INPUT', 'TES-6 has a subtask of its own: TES-8 (Write tests). Delete it first.')),
    ).toEqual({
      kind: 'hasChildren',
      children: [{ readableId: 'TES-8', title: 'Write tests' }],
      message: 'TES-6 has a subtask of its own: TES-8 (Write tests). Delete it first.',
    });
  });

  it('maps every documented case', () => {
    expect(toDeleteSubtaskFailure(refusal('NOT_FOUND', "Task 'x' was not found."))).toEqual({
      kind: 'notFound',
      message: "Task 'x' was not found.",
    });
    expect(toDeleteSubtaskFailure(refusal('AUTH_NOT_AUTHORIZED', 'Only writers.'))).toEqual({ kind: 'refused', message: 'Only writers.' });
    expect(toDeleteSubtaskFailure(refusal('PROJECT_ARCHIVED', 'Archived.'))).toEqual({ kind: 'refused', message: 'Archived.' });
    expect(toDeleteSubtaskFailure(refusal('BAD_USER_INPUT', 'TES-5 is not a subtask. Only subtasks can be deleted.'))).toEqual({
      kind: 'refused',
      message: 'TES-5 is not a subtask. Only subtasks can be deleted.',
    });
    expect(toDeleteSubtaskFailure(refusal('AUTH_NOT_AUTHENTICATED', 'Not authorized.'))).toEqual({
      kind: 'refused',
      message: SESSION_EXPIRED,
    });
    expect(toDeleteSubtaskFailure(new NetworkError(new TypeError('Network request failed')))).toEqual({ kind: 'uncertain' });
    expect(toDeleteSubtaskFailure(new GraphQLResponseError([{ message: 'Unexpected Execution Error' }], 500))).toEqual({
      kind: 'uncertain',
    });
  });
});
