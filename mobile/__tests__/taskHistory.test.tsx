import { act, fireEvent, screen } from 'expo-router/testing-library';
import { AppState } from 'react-native';

import { BOARD_WITH_TASKS_QUERY, PROJECTS_QUERY, ARCHIVED_PROJECTS_QUERY } from '../src/api/boards';
import { TASK_HISTORY_QUERY, type TaskHistoryEntryNode } from '../src/api/taskHistory';
import { setSession } from '../src/auth/session';
import { taskHistoryAssigneeText, taskHistoryEntryTitle, taskHistoryValue, toTaskHistoryEntry, uniqueTaskHistoryEntries } from '../src/domain/taskHistory';
import { API_URL, BOARD_ID, PROJECTS, boardResponse, gqlError, taskNode } from '../test-utils/fakeBackend';
import { meResponse, renderApp, storedSession } from '../test-utils/renderApp';
import { resetSecureStore } from '../test-utils/secureStoreMock';

jest.mock('expo-secure-store', () => require('../test-utils/secureStoreMock'));

const TASK_ID = taskNode().id;
const CHILD_ID = '01a18766-8315-7c9c-90fd-5657de973499';
const ACTOR = { id: 'actor-1', email: 'mina@example.com' };
const appStateListeners = new Set<(state: string) => void>();

function entry(id: string, field = 'STATUS', oldValue: string | null = 'TO_DO', newValue: string | null = 'IN_PROGRESS'): TaskHistoryEntryNode {
  return {
    id,
    createdAt: '2026-12-10T10:42:00.000Z',
    actor: ACTOR,
    changes: [{ field, oldValue, newValue, assignee: null }],
  };
}

function mockBackend({
  role = 'OWNER',
  history = [entry('history-1')],
  historyUnavailable = false,
  taskUnavailable = false,
}: {
  role?: string;
  history?: TaskHistoryEntryNode[];
  historyUnavailable?: boolean;
  taskUnavailable?: boolean;
} = {}) {
  let currentRole = role;
  let unavailable = historyUnavailable;
  const entries = [...history];
  const fetchMock = jest.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as { query: string; variables?: Record<string, unknown> };
    const respond = (payload: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(payload) });
    if (body.query === PROJECTS_QUERY || body.query === ARCHIVED_PROJECTS_QUERY) {
      const projects = PROJECTS.map((project) => ({
        ...project,
        role: project.id === PROJECTS[1].id ? currentRole : 'WRITER',
        isArchived: false,
      }));
      return respond({ data: { projects } });
    }
    if (body.query === BOARD_WITH_TASKS_QUERY) {
      if (taskUnavailable) return respond(gqlError('NOT_FOUND', 'Task unavailable.'));
      const parent = taskNode({ id: TASK_ID, readableId: 'TES-1', title: 'Launch checklist', parentTaskId: null });
      const child = taskNode({ id: CHILD_ID, readableId: 'TES-2', title: 'Child task', parentTaskId: TASK_ID });
      return respond(boardResponse([parent, child]).body);
    }
    if (body.query === TASK_HISTORY_QUERY) {
      if (unavailable) return respond(gqlError('NOT_FOUND', 'Task history unavailable.'));
      const page = Number(body.variables?.page ?? 1);
      const pageSize = Number(body.variables?.pageSize ?? 2);
      const totalPages = Math.ceil(entries.length / pageSize);
      return respond({
        data: {
          taskHistory: {
            items: entries.slice((page - 1) * pageSize, page * pageSize),
            totalCount: entries.length,
            page,
            pageSize,
            totalPages,
            hasPreviousPage: page > 1 && totalPages > 0,
            hasNextPage: page < totalPages,
          },
        },
      });
    }
    if (body.query.includes('query Me') || body.query.includes('me {')) return respond(meResponse().body);
    return respond({ data: null, errors: [{ message: 'Unexpected request in task history test.' }] });
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return {
    entries,
    fetchMock,
    setUnavailable: (value: boolean) => { unavailable = value; },
    setRole: (value: string) => { currentRole = value; },
  };
}

async function openHistory(taskId = TASK_ID, server = mockBackend()) {
  resetSecureStore(storedSession());
  const router = await renderApp(`/tasks/${taskId}/history?boardId=${BOARD_ID}`);
  return { router, ...server };
}

function historyRequests(fetchMock: jest.Mock) {
  return fetchMock.mock.calls
    .map(([, init]) => JSON.parse((init as RequestInit).body as string) as { query: string; variables?: Record<string, unknown> })
    .filter((request) => request.query === TASK_HISTORY_QUERY);
}

beforeEach(() => {
  process.env.EXPO_PUBLIC_API_URL = API_URL;
  setSession(null);
  appStateListeners.clear();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    const handler = listener as (state: string) => void;
    appStateListeners.add(handler);
    return { remove: () => appStateListeners.delete(handler) } as ReturnType<typeof AppState.addEventListener>;
  });
});
afterEach(() => jest.restoreAllMocks());

describe('task history', () => {
  it.each(['OWNER', 'WRITER', 'READER'])('%s can read immutable history', async (role) => {
    const server = mockBackend({ role });
    await openHistory(TASK_ID, server);

    expect(await screen.findByTestId('history-entry-history-1')).toBeTruthy();
    expect(screen.getByText('Status changed')).toBeTruthy();
    expect(screen.getAllByText('Before', { exact: true }).length).toBeGreaterThan(0);
    expect(screen.getByText('To do')).toBeTruthy();
    expect(screen.getByText('In progress')).toBeTruthy();
    expect(screen.queryByText('Delete')).toBeNull();
    expect(screen.queryByText('Edit')).toBeNull();
    expect(historyRequests(server.fetchMock)[0].variables).toEqual({ taskId: TASK_ID, page: 1, pageSize: 2 });
  });

  it('uses the selected subtask ID and keeps a multi-field operation in one card in API order', async () => {
    const combined = entry('combined', 'TITLE', 'Prepare checklist', 'Launch checklist');
    combined.changes.push(
      { field: 'DESCRIPTION', oldValue: 'Check the release.', newValue: 'First line\nSecond line', assignee: null },
      { field: 'DUE_DATE', oldValue: '2026-12-15', newValue: '2026-12-18', assignee: null },
    );
    const server = mockBackend({ history: [combined] });
    await openHistory(CHILD_ID, server);

    expect(await screen.findByText('3 fields changed')).toBeTruthy();
    expect(screen.getByTestId('history-entry-combined')).toBeTruthy();
    expect(screen.getByText('Prepare checklist')).toBeTruthy();
    expect(screen.getByText('Launch checklist')).toBeTruthy();
    expect(screen.getByText('First line\nSecond line')).toBeTruthy();
    expect(screen.getAllByText('Before', { exact: true }).length).toBeGreaterThan(0);
    expect(historyRequests(server.fetchMock)[0].variables?.taskId).toBe(CHILD_ID);
    expect(screen.queryByTestId('history-entry-STATUS')).toBeNull();
  });

  it('expands and collapses the full description without losing line breaks', async () => {
    const longText = `${'Complete the handoff steps.\n'.repeat(20)}Final release checklist.`;
    const description = entry('description', 'DESCRIPTION', 'Check the release.', longText);
    const server = mockBackend({ history: [description] });
    await openHistory(TASK_ID, server);
    await screen.findByTestId('history-entry-description');

    const value = screen.getByTestId('history-value-description-0-new');
    expect(value.props.numberOfLines).toBe(4);
    await fireEvent.press(screen.getByTestId('history-expand-description-0-new'));
    expect(screen.getByTestId('history-value-description-0-new').props.numberOfLines).toBeUndefined();
    expect(screen.getByText(longText)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('history-expand-description-0-new'));
    expect(screen.getByTestId('history-value-description-0-new').props.numberOfLines).toBe(4);
  });

  it('pages using server metadata and refreshes the newest page when the app returns to foreground', async () => {
    const server = mockBackend({ history: [entry('h1'), entry('h2'), entry('h3')] });
    await openHistory(TASK_ID, server);
    expect(await screen.findByTestId('history-entry-h1')).toBeTruthy();
    expect(screen.getByTestId('history-range')).toHaveTextContent('1–2 of 3 retained entries');

    await fireEvent.press(screen.getByTestId('history-older'));
    expect(await screen.findByTestId('history-entry-h3')).toBeTruthy();
    expect(screen.queryByTestId('history-entry-h1')).toBeNull();
    expect(historyRequests(server.fetchMock).at(-1)?.variables?.page).toBe(2);

    server.entries.unshift(entry('newest'));
    await act(async () => {
      appStateListeners.forEach((listener) => listener('background'));
      appStateListeners.forEach((listener) => listener('active'));
    });
    expect(await screen.findByTestId('history-entry-newest')).toBeTruthy();
    expect(screen.getByTestId('history-range')).toHaveTextContent('1–2 of 4 retained entries');
  });

  it('shows a valid empty state and formats nulls and dates without a timezone shift', async () => {
    await openHistory(TASK_ID, mockBackend({ history: [] }));
    expect(await screen.findByTestId('history-empty')).toHaveTextContent(/Initial task creation is not included/);
    expect(taskHistoryValue('DUE_DATE', null)).toBe('Not set');
    expect(taskHistoryValue('STORY_POINTS', null)).toBe('Not set');
    expect(taskHistoryValue('DUE_DATE', '2026-12-05')).toBe('Dec 5, 2026');
    expect(taskHistoryValue('PRIORITY', 'CRITICAL')).toBe('Critical');
    expect(taskHistoryValue('STATUS', 'CANCELLED')).toBe('Cancelled');
    expect(taskHistoryValue('STORY_POINTS', '8')).toBe('8');
  });

  it('handles deleted actors and assignees and keeps backend change order and entry IDs', () => {
    const assigned = entry('assigned', 'ASSIGNEE_ADDED', null, null);
    assigned.actor = null;
    assigned.changes[0].assignee = null;
    expect(taskHistoryAssigneeText(assigned.changes[0], assigned.actor)).toBe('User unavailable assigned Unavailable user to this task.');

    const multi = entry('multi', 'TITLE');
    multi.changes.push({ field: 'DESCRIPTION', oldValue: null, newValue: 'Full text', assignee: null });
    expect(taskHistoryEntryTitle(toTaskHistoryEntry(multi))).toBe('Title and Description changed');
    expect(toTaskHistoryEntry(multi).changes.map((change) => change.field)).toEqual(['TITLE', 'DESCRIPTION']);
    expect(uniqueTaskHistoryEntries([multi, { ...multi, createdAt: '2026-12-11T00:00:00Z' }])).toHaveLength(1);
  });

  it('clears history after NOT_FOUND and never presents the cached entry', async () => {
    const server = mockBackend();
    await openHistory(TASK_ID, server);
    expect(await screen.findByTestId('history-entry-history-1')).toBeTruthy();
    server.setUnavailable(true);

    await fireEvent.press(screen.getByTestId('history-refresh'));

    expect(await screen.findByTestId('access-unavailable')).toBeTruthy();
    expect(screen.queryByTestId('history-entry-history-1')).toBeNull();
  });

  it('opens history from task details and returns to the same task', async () => {
    const server = mockBackend();
    resetSecureStore(storedSession());
    const router = await renderApp(`/tasks/${TASK_ID}?boardId=${BOARD_ID}`);
    await fireEvent.press(await screen.findByTestId('task-history-button'));
    expect(await screen.findByTestId('history-entry-history-1')).toBeTruthy();
    expect(historyRequests(server.fetchMock)[0].variables?.taskId).toBe(TASK_ID);

    await fireEvent.press(screen.getByTestId('close-button'));
    expect(await screen.findByTestId('task-details-screen')).toBeTruthy();
    expect(router).toBeTruthy();
  });
});
