import { act, fireEvent, screen, waitFor, within } from 'expo-router/testing-library';
import { AppState } from 'react-native';

import { BOARD_WITH_TASKS_QUERY, PROJECTS_QUERY } from '../src/api/boards';
import { NOTIFICATIONS_QUERY, type NotificationNode } from '../src/api/notifications';
import { setSession } from '../src/auth/session';
import { notificationDateChangeText, notificationDescription, notificationSupportingNote, notificationTitle, NOTIFICATIONS_PAGE_SIZE } from '../src/domain/notifications';
import { API_URL, BOARD_ID, PROJECT_ID, PROJECTS, boardResponse, gqlError, projectsResponse, taskNode } from '../test-utils/fakeBackend';
import { meResponse, renderApp, storedSession } from '../test-utils/renderApp';
import { resetSecureStore } from '../test-utils/secureStoreMock';

jest.mock('expo-secure-store', () => require('../test-utils/secureStoreMock'));

const TASK_ID = taskNode().id;
const ACTOR_ID = '01a18766-479c-7ec2-be3f-3c3a00989ad6';
const foregroundListeners = new Set<(state: string) => void>();

function notification(
  id: string,
  type: NotificationNode['type'] = 'TASK_ASSIGNED',
  overrides: Partial<NotificationNode> = {},
): NotificationNode {
  return {
    id,
    type,
    createdAt: '2026-12-10T10:42:00.000Z',
    actor: { id: ACTOR_ID, email: 'self@example.com' },
    task: {
      id: TASK_ID,
      readableId: 'TES-24',
      title: 'Launch checklist',
      projectId: PROJECT_ID,
      projectName: 'Website redesign',
      boardId: BOARD_ID,
    },
    dateChanges: [],
    ...overrides,
  };
}

type QueryError = 'network' | 'unauthorized' | null;

function mockBackend(initial: NotificationNode[] = [], options: { role?: string; accessDenied?: boolean } = {}) {
  const notifications = [...initial];
  let nextQueryError: QueryError = null;
  let accessDenied = options.accessDenied ?? false;
  let taskTitle = 'Launch checklist';
  const fetchMock = jest.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as { query: string; variables?: Record<string, unknown> };
    const respond = (payload: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(payload) });
    if (body.query === NOTIFICATIONS_QUERY) {
      if (nextQueryError === 'network') {
        nextQueryError = null;
        throw new TypeError('Network request failed');
      }
      if (nextQueryError === 'unauthorized') {
        nextQueryError = null;
        return respond(gqlError('AUTH_NOT_AUTHENTICATED', 'The current user is not authorized to access this resource.'));
      }
      const page = Number(body.variables?.page ?? 1);
      const pageSize = Number(body.variables?.pageSize ?? 20);
      const totalPages = Math.ceil(notifications.length / pageSize);
      return respond({
        data: {
          notifications: {
            items: notifications.slice((page - 1) * pageSize, page * pageSize),
            totalCount: notifications.length,
            page,
            pageSize,
            totalPages,
            hasNextPage: page < totalPages,
            hasPreviousPage: page > 1 && totalPages > 0,
          },
        },
      });
    }
    if (body.query === BOARD_WITH_TASKS_QUERY) {
      if (accessDenied) return respond(gqlError('NOT_FOUND', `Board '${BOARD_ID}' was not found.`));
      return respond(boardResponse([taskNode({ id: TASK_ID, title: taskTitle })]).body);
    }
    if (body.query === PROJECTS_QUERY) {
      return respond(projectsResponse(PROJECTS.map((project) => ({
        ...project,
        role: project.id === PROJECT_ID ? options.role ?? 'WRITER' : 'WRITER',
        isArchived: false,
      }))).body);
    }
    if (body.query.includes('query Me') || body.query.includes('me {')) return respond(meResponse().body);
    return respond({ data: null, errors: [{ message: 'Unexpected request in notifications test.' }] });
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return {
    fetchMock,
    notifications,
    setNextQueryError: (error: QueryError) => { nextQueryError = error; },
    setAccessDenied: (value: boolean) => { accessDenied = value; },
    setTaskTitle: (value: string) => { taskTitle = value; },
  };
}

async function openInbox(server = mockBackend()) {
  resetSecureStore(storedSession());
  const router = await renderApp('/notifications');
  return { router, ...server };
}

function callsFor(fetchMock: jest.Mock, query: string) {
  return fetchMock.mock.calls
    .map(([, init]) => ({
      ...JSON.parse((init as RequestInit).body as string) as { query: string; variables?: Record<string, unknown> },
      headers: new Headers((init as RequestInit).headers),
    }))
    .filter((call) => call.query === query);
}

async function pullToRefresh() {
  const scroll = screen.getByTestId('notifications-screen-scroll');
  const { refreshControl } = scroll.props as { refreshControl: { props: { onRefresh: () => void } } };
  await act(async () => refreshControl.props.onRefresh());
}

beforeEach(() => {
  process.env.EXPO_PUBLIC_API_URL = API_URL;
  setSession(null);
  foregroundListeners.clear();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    const handler = listener as (state: string) => void;
    foregroundListeners.add(handler);
    return { remove: () => foregroundListeners.delete(handler) } as ReturnType<typeof AppState.addEventListener>;
  });
});
afterEach(() => jest.restoreAllMocks());

describe('notification inbox', () => {
  it('opens the private inbox from the projects landing screen', async () => {
    resetSecureStore(storedSession());
    const server = mockBackend();
    const router = await renderApp('/');
    expect(await screen.findByTestId('projects-screen')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('notifications-inbox'));
    await waitFor(() => expect(router).toHavePathname('/notifications'));
    expect(await screen.findByTestId('notifications-empty')).toBeTruthy();
    expect(callsFor(server.fetchMock, NOTIFICATIONS_QUERY)).toHaveLength(1);
  });

  it('uses the authenticated user inbox, renders all event types, and pages in backend order', async () => {
    const items = [
      notification('n-1', 'TASK_ASSIGNED'),
      notification('n-2', 'TASK_UNASSIGNED'),
      notification('n-3', 'BLOCKING_TASK_DONE'),
      notification('n-4', 'BLOCKING_TASK_REOPENED', { actor: null }),
      notification('n-5', 'TASK_DATES_CHANGED', {
        dateChanges: [
          { field: 'START_DATE', oldDate: null, newDate: '2026-12-07T00:00:00Z' },
          { field: 'DUE_DATE', oldDate: '2026-12-05T00:00:00Z', newDate: null },
        ],
      }),
    ];
    const server = mockBackend(items);
    await openInbox(server);

    expect(await screen.findByText('You were assigned a task')).toBeTruthy();
    expect(screen.getByText('You were unassigned from a task')).toBeTruthy();
    expect(screen.getByText('1–2 of 5 notifications')).toBeTruthy();
    expect(within(screen.getByTestId('notification-n-1')).getByText('self@example.com')).toBeTruthy();
    expect(within(screen.getByTestId('notification-n-1')).getByText('Website redesign ·', { exact: false })).toBeTruthy();
    const query = callsFor(server.fetchMock, NOTIFICATIONS_QUERY);
    expect(query[0].variables).toEqual({ page: 1, pageSize: NOTIFICATIONS_PAGE_SIZE });
    expect(query[0].headers.get('Authorization')).toBe('Bearer test-access-token');
    expect(query[0].variables).not.toHaveProperty('userId');

    await fireEvent.press(screen.getByTestId('notifications-older'));
    expect(await screen.findByText('A blocking task was completed')).toBeTruthy();
    expect(screen.getByText('Open the prerequisite to view its current status.')).toBeTruthy();
    expect(screen.getByText('Other prerequisites may still block your work.')).toBeTruthy();
    expect(screen.getByText('A blocking task was reopened')).toBeTruthy();
    expect(within(screen.getByTestId('notification-n-4')).queryByText('self@example.com')).toBeNull();

    await fireEvent.press(screen.getByTestId('notifications-older'));
    expect(await screen.findByText('Task dates were changed')).toBeTruthy();
    expect(screen.getByText('Start date changed from Not set to Dec 7, 2026.')).toBeTruthy();
    expect(screen.getByText('Due date changed from Dec 5, 2026 to Not set.')).toBeTruthy();
    expect(callsFor(server.fetchMock, NOTIFICATIONS_QUERY).map((call) => call.variables?.page)).toEqual([1, 2, 3]);
  });

  it('keeps unavailable targets in the inbox without showing protected details or a task link', async () => {
    const removed = notification('removed', 'TASK_DATES_CHANGED', {
      actor: { id: ACTOR_ID, email: 'former-member@example.com' },
      task: null,
      dateChanges: [{ field: 'DUE_DATE', oldDate: '2026-12-05T00:00:00Z', newDate: null }],
    });
    const deletedActor = notification('deleted-actor', 'TASK_ASSIGNED', { actor: null, task: null });
    await openInbox(mockBackend([removed, deletedActor]));

    expect(await screen.findByTestId('notification-removed')).toBeTruthy();
    expect(within(screen.getByTestId('notification-removed')).getByText('This task is no longer available.')).toBeTruthy();
    expect(within(screen.getByTestId('notification-removed')).getByText('former-member@example.com')).toBeTruthy();
    expect(screen.getByTestId('notification-deleted-actor')).toBeTruthy();
    expect(within(screen.getByTestId('notification-deleted-actor')).getByText('User unavailable')).toBeTruthy();
    expect(screen.queryByText('Launch checklist')).toBeNull();
    expect(screen.queryByText('Website redesign')).toBeNull();
    expect(screen.queryByText(/Due date changed/)).toBeNull();
    expect(screen.queryByText('deleted-actor@example.com')).toBeNull();
    expect(screen.queryByTestId('open-notification-task-removed')).toBeNull();
    expect(screen.queryByTestId('open-notification-task-deleted-actor')).toBeNull();
  });

  it('shows an empty inbox as a valid state', async () => {
    await openInbox(mockBackend());
    expect(await screen.findByTestId('notifications-empty')).toBeTruthy();
    expect(screen.getByText('No notifications yet. Relevant task updates will appear here.')).toBeTruthy();
    expect(screen.queryByTestId('notifications-range')).toBeNull();
  });

  it('replaces page one on refresh so shifted notifications are not duplicated', async () => {
    const server = mockBackend([
      notification('n-1'),
      notification('n-2'),
      notification('n-3'),
      notification('n-4'),
    ]);
    await openInbox(server);
    expect(await screen.findByTestId('notification-n-1')).toBeTruthy();
    expect(screen.getByTestId('notification-n-2')).toBeTruthy();
    server.notifications.unshift(notification('newest'));
    await fireEvent.press(screen.getByTestId('notifications-refresh'));

    expect(await screen.findByTestId('notification-newest')).toBeTruthy();
    expect(screen.getByTestId('notification-n-1')).toBeTruthy();
    expect(screen.queryByTestId('notification-n-2')).toBeNull();
    await fireEvent.press(screen.getByTestId('notifications-older'));
    expect(await screen.findByTestId('notification-n-2')).toBeTruthy();
    expect(screen.getByTestId('notification-n-3')).toBeTruthy();
    expect(screen.queryByTestId('notification-n-1')).toBeNull();
  });

  it('refreshes page one when the user pulls to refresh', async () => {
    const server = mockBackend([notification('before-pull')]);
    await openInbox(server);
    expect(await screen.findByTestId('notification-before-pull')).toBeTruthy();
    server.notifications.unshift(notification('after-pull'));

    await pullToRefresh();

    expect(await screen.findByTestId('notification-after-pull')).toBeTruthy();
    expect(callsFor(server.fetchMock, NOTIFICATIONS_QUERY).map((call) => call.variables?.page)).toEqual([1, 1]);
  });

  it('recovers when the requested page falls past the new last page', async () => {
    const server = mockBackend([notification('still-here'), notification('removed-1'), notification('removed-2')]);
    await openInbox(server);
    expect(await screen.findByTestId('notification-still-here')).toBeTruthy();
    server.notifications.splice(1);

    await fireEvent.press(screen.getByTestId('notifications-older'));

    expect(await screen.findByText('1–1 of 1 notifications')).toBeTruthy();
    expect(screen.getByTestId('notification-still-here')).toBeTruthy();
    expect(screen.queryByTestId('notifications-page-empty')).toBeNull();
    expect(callsFor(server.fetchMock, NOTIFICATIONS_QUERY).map((call) => call.variables?.page)).toEqual([1, 2, 1]);
  });

  it('opens the returned task IDs and refreshes page one when returning to the inbox', async () => {
    const server = mockBackend([notification('open-me')]);
    const { router } = await openInbox(server);
    await fireEvent.press(await screen.findByTestId('open-notification-task-open-me'));
    expect(router).toHavePathname(`/tasks/${TASK_ID}`);
    expect(await screen.findByTestId('task-title')).toHaveTextContent('Launch checklist');
    const boardCall = callsFor(server.fetchMock, BOARD_WITH_TASKS_QUERY).at(-1);
    expect(boardCall?.variables).toEqual({ boardId: BOARD_ID });

    server.setTaskTitle('Updated from the backend');
    server.notifications.unshift(notification('new-while-away'));
    await fireEvent.press(screen.getByTestId('close-button'));
    await waitFor(() => expect(router).toHavePathname('/notifications'));
    expect(await screen.findByTestId('notification-new-while-away')).toBeTruthy();
    expect(callsFor(server.fetchMock, NOTIFICATIONS_QUERY).map((call) => call.variables?.page)).toEqual([1, 1]);
  });

  it('returns to the inbox with no stale task details when access is revoked after loading', async () => {
    const server = mockBackend([notification('revoke-me')]);
    await openInbox(server);
    await screen.findByTestId('notification-revoke-me');
    server.setAccessDenied(true);
    await fireEvent.press(screen.getByTestId('open-notification-task-revoke-me'));

    expect(await screen.findByTestId('notification-task-unavailable')).toBeTruthy();
    expect(screen.getByText('This task is no longer available.')).toBeTruthy();
    expect(screen.queryByText('Website redesign')).toBeNull();
    await fireEvent.press(screen.getByTestId('back-to-notifications'));
    expect(await screen.findByTestId('notification-revoke-me')).toBeTruthy();
  });

  it('refreshes page one when the app returns to the foreground', async () => {
    const server = mockBackend([notification('first')]);
    await openInbox(server);
    expect(await screen.findByTestId('notification-first')).toBeTruthy();
    server.notifications.unshift(notification('foreground'));

    await act(async () => {
      foregroundListeners.forEach((listener) => listener('background'));
      foregroundListeners.forEach((listener) => listener('active'));
    });

    expect(await screen.findByTestId('notification-foreground')).toBeTruthy();
  });

  it('shows a retry on query failure and preserves loaded activity on refresh failure', async () => {
    const initialErrorServer = mockBackend();
    initialErrorServer.setNextQueryError('network');
    await openInbox(initialErrorServer);
    expect(await screen.findByTestId('notifications-retry')).toBeTruthy();
    initialErrorServer.notifications.push(notification('retry-success'));
    await fireEvent.press(screen.getByTestId('notifications-retry'));
    expect(await screen.findByTestId('notification-retry-success')).toBeTruthy();

    const refreshServer = mockBackend([notification('last-loaded')]);
    await openInbox(refreshServer);
    expect(await screen.findByTestId('notification-last-loaded')).toBeTruthy();
    refreshServer.setNextQueryError('network');
    await fireEvent.press(screen.getByTestId('notifications-refresh'));
    expect(await screen.findByText(/Couldn’t refresh\. Showing the last loaded activity\./)).toBeTruthy();
    expect(screen.getByTestId('notification-last-loaded')).toBeTruthy();
  });
});

describe('notification formatting', () => {
  it.each([
    ['TASK_ASSIGNED', 'You were assigned a task'],
    ['TASK_UNASSIGNED', 'You were unassigned from a task'],
    ['BLOCKING_TASK_DONE', 'A blocking task was completed'],
    ['BLOCKING_TASK_REOPENED', 'A blocking task was reopened'],
    ['TASK_DATES_CHANGED', 'Task dates were changed'],
    ['FUTURE_EVENT', 'Task activity'],
  ] as const)('uses the event label for %s', (type, title) => {
    expect(notificationTitle(type)).toBe(title);
  });

  it('formats historical date changes using their UTC calendar day', () => {
    expect(notificationDateChangeText({ field: 'START_DATE', oldDate: null, newDate: '2026-12-07T00:00:00Z' }))
      .toBe('Start date changed from Not set to Dec 7, 2026.');
  });

  it.each([
    ['America/Los_Angeles', 'negative UTC offset'],
    ['Pacific/Auckland', 'positive UTC offset'],
  ])('keeps date-change calendar days unchanged in a %s time zone', (timeZone) => {
    const previousTimeZone = process.env.TZ;
    process.env.TZ = timeZone;
    try {
      expect(notificationDateChangeText({
        field: 'DUE_DATE',
        oldDate: '2026-12-04T00:00:00Z',
        newDate: '2026-12-05T00:00:00Z',
      })).toBe('Due date changed from Dec 4, 2026 to Dec 5, 2026.');
    } finally {
      if (previousTimeZone === undefined) delete process.env.TZ;
      else process.env.TZ = previousTimeZone;
    }
  });

  it('uses the assignment and dependency guidance shown in the notification designs', () => {
    expect(notificationDescription('TASK_UNASSIGNED')).toBe('You can still open it while you remain a project member.');
    expect(notificationDescription('BLOCKING_TASK_REOPENED')).toBe('It may block your work again. Check the current task status.');
    expect(notificationSupportingNote('BLOCKING_TASK_DONE')).toBe('Other prerequisites may still block your work.');
    expect(notificationSupportingNote('TASK_ASSIGNED')).toBeNull();
  });
});
