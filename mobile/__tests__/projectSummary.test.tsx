import { router as appRouter } from 'expo-router';
import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library';
import { AppState } from 'react-native';

import { BACKLOG_QUERY } from '../src/api/backlog';
import { ARCHIVED_PROJECTS_QUERY, PROJECTS_QUERY, type ProjectNode } from '../src/api/boards';
import { PROJECT_SUMMARY_QUERY, type ProjectSummaryNode } from '../src/api/projectSummary';
import { setSession } from '../src/auth/session';
import { PROJECT_PROGRESS_STATUSES } from '../src/domain/projectSummary';
import { API_URL, BOARD_ID, PROJECT_ID, PROJECTS, gqlError } from '../test-utils/fakeBackend';
import { meResponse, renderApp, storedSession } from '../test-utils/renderApp';
import { resetSecureStore } from '../test-utils/secureStoreMock';

jest.mock('expo-secure-store', () => require('../test-utils/secureStoreMock'));

const OTHER_PROJECT = PROJECTS[0].id;
const summaryOf = (overrides: Partial<ProjectSummaryNode> = {}): ProjectSummaryNode => ({
  projectId: PROJECT_ID,
  totalCount: 12,
  subtaskCount: 3,
  statuses: [
    { status: 'BACKLOG', count: 4, subtaskCount: 1, percent: 33.33 },
    { status: 'TO_DO', count: 3, subtaskCount: 1, percent: 25 },
    { status: 'IN_PROGRESS', count: 2, subtaskCount: 0, percent: 16.67 },
    { status: 'DONE', count: 3, subtaskCount: 1, percent: 25 },
    { status: 'CANCELLED', count: 0, subtaskCount: 0, percent: 0 },
  ],
  ...overrides,
});

const thirds = (): ProjectSummaryNode => ({
  projectId: PROJECT_ID,
  totalCount: 3,
  subtaskCount: 1,
  statuses: [
    { status: 'BACKLOG', count: 1, subtaskCount: 1, percent: 33.33 },
    { status: 'TO_DO', count: 1, subtaskCount: 0, percent: 33.33 },
    { status: 'IN_PROGRESS', count: 1, subtaskCount: 0, percent: 33.33 },
    { status: 'DONE', count: 0, subtaskCount: 0, percent: 0 },
    { status: 'CANCELLED', count: 0, subtaskCount: 0, percent: 0 },
  ],
});

const zeroSummary = (): ProjectSummaryNode => ({
  projectId: PROJECT_ID,
  totalCount: 0,
  subtaskCount: 0,
  statuses: PROJECT_PROGRESS_STATUSES.map((status) => ({ status, count: 0, subtaskCount: 0, percent: 0 })),
});

const canceledSummary = (): ProjectSummaryNode => ({
  projectId: PROJECT_ID,
  totalCount: 13,
  subtaskCount: 3,
  statuses: [
    { status: 'BACKLOG', count: 4, subtaskCount: 1, percent: 30.77 },
    { status: 'TO_DO', count: 3, subtaskCount: 1, percent: 23.08 },
    { status: 'IN_PROGRESS', count: 2, subtaskCount: 0, percent: 15.38 },
    { status: 'DONE', count: 3, subtaskCount: 1, percent: 23.08 },
    { status: 'CANCELLED', count: 1, subtaskCount: 0, percent: 7.69 },
  ],
});

type Reply = { body: unknown; status?: number } | 'network-error' | Promise<{ body: unknown; status?: number }>;
type BacklogReply = { items?: unknown[]; totalCount?: number };

const summaryReply = (summary: ProjectSummaryNode, projectId = summary.projectId): Reply => ({
  body: { data: { projectSummary: { ...summary, projectId } } },
});

const backlogReply = (reply: BacklogReply = {}): Reply => ({
  body: {
    data: {
      backlog: {
        items: reply.items ?? [],
        totalCount: reply.totalCount ?? 0,
        page: 1,
        pageSize: 20,
        totalPages: reply.totalCount ? 1 : 0,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    },
  },
});

function projectNodes(): ProjectNode[] {
  return PROJECTS.map((project) => ({
    ...project,
    role: project.id === PROJECT_ID ? 'READER' : 'WRITER',
    isArchived: false,
  }));
}

function backend(summaries: Reply[], backlogs: Reply[] = [], archivedProjectId?: string) {
  const summaryQueue = [...summaries];
  const backlogQueue = [...backlogs];
  const fetchMock = jest.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as { query: string; variables?: Record<string, unknown> };
    const respond = (payload: unknown, status = 200) => ({
      ok: status < 400,
      status,
      text: async () => JSON.stringify(payload),
    });
    if (body.query === PROJECTS_QUERY) {
      const active = projectNodes().filter((project) => project.id !== archivedProjectId);
      return respond({ data: { projects: active } });
    }
    if (body.query === ARCHIVED_PROJECTS_QUERY) {
      const archived = projectNodes()
        .filter((project) => project.id === archivedProjectId)
        .map((project) => ({ ...project, isArchived: true }));
      return respond({ data: { projects: archived } });
    }
    if (body.query === PROJECT_SUMMARY_QUERY) {
      const next = summaryQueue.shift();
      if (next === undefined) throw new Error('unexpected projectSummary request');
      if (next === 'network-error') throw new TypeError('Network request failed');
      const result = await next;
      return respond(result.body, result.status);
    }
    if (body.query === BACKLOG_QUERY) {
      const next = backlogQueue.shift();
      if (next === undefined) throw new Error('unexpected backlog request');
      if (next === 'network-error') throw new TypeError('Network request failed');
      const result = await next;
      return respond(result.body, result.status);
    }
    if (body.query.includes('me {') || body.query.includes('query Me')) return respond(meResponse().body);
    return respond({ data: null, errors: [{ message: 'Not part of this test' }] });
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return { fetchMock, summaryQueue, backlogQueue };
}

const callsFor = (fetchMock: jest.Mock, query: string) =>
  fetchMock.mock.calls
    .map(([, init]) => JSON.parse((init as RequestInit).body as string) as { query: string; variables: Record<string, unknown> })
    .filter((call) => call.query === query);

const summaryUrl = (projectId = PROJECT_ID) => `/projects/${projectId}/summary`;

async function openSummary(
  summaries: Reply[],
  url = summaryUrl(),
  backlogs: Reply[] = [],
  archivedProjectId?: string,
) {
  resetSecureStore(storedSession());
  const server = backend(summaries, backlogs, archivedProjectId);
  const router = await renderApp(url);
  return { ...server, router };
}

async function pullToRefresh() {
  const { refreshControl } = screen.getByTestId('project-summary-screen-scroll').props as {
    refreshControl: { props: { onRefresh: () => void } };
  };
  await act(async () => refreshControl.props.onRefresh());
}

const appStateListeners = new Set<(state: string) => void>();
async function backToForeground() {
  await act(async () => {
    appStateListeners.forEach((listener) => listener('background'));
    appStateListeners.forEach((listener) => listener('active'));
  });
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

describe('Project progress summary', () => {
  it('opens from the project workspace and displays the authoritative summary for its project id', async () => {
    const { fetchMock, router } = await openSummary([summaryReply(summaryOf())], `/projects/${PROJECT_ID}`);
    await fireEvent.press(await screen.findByTestId('project-summary-button'));
    await waitFor(() => expect(router).toHavePathname(summaryUrl()));

    expect(await screen.findByTestId('project-summary-total')).toHaveTextContent('12 items');
    expect(screen.getByTestId('project-summary-subtasks')).toHaveTextContent('Including 3 subtasks · Each item counted once');
    expect(screen.getByTestId('project-summary-subtitle')).toHaveTextContent('Test Project · All boards');
    expect(screen.getByText('Backlog')).toBeOnTheScreen();
    expect(screen.getByText('To do')).toBeOnTheScreen();
    expect(screen.getByText('In progress')).toBeOnTheScreen();
    expect(screen.getByText('Done')).toBeOnTheScreen();
    expect(screen.getByLabelText('Cancelled, 0 tasks, 0%')).toBeOnTheScreen();
    expect(screen.getByTestId('project-summary-status-BACKLOG')).toHaveTextContent(/4\s+\/\s+33\.33%/);
    expect(screen.getByTestId('project-summary-status-TO_DO')).toHaveTextContent(/3\s+\/\s+25%/);
    expect(screen.getByTestId('project-summary-status-IN_PROGRESS')).toHaveTextContent(/2\s+\/\s+16\.67%/);

    const calls = callsFor(fetchMock, PROJECT_SUMMARY_QUERY);
    expect(calls).toHaveLength(1);
    expect(calls[0].variables).toEqual({ projectId: PROJECT_ID });
    expect(calls[0].query).toContain('totalCount');
    expect(calls[0].query).toContain('subtaskCount');
    expect(calls[0].query).toContain('percent');
    expect(calls[0].query).not.toContain('forecast');
    expect(callsFor(fetchMock, BACKLOG_QUERY)).toHaveLength(0);
  });

  it('keeps the loading state separate from a valid zero-work project', async () => {
    let release!: (reply: { body: unknown }) => void;
    const pending = new Promise<{ body: unknown }>((resolve) => (release = resolve));
    await openSummary([pending]);

    expect(screen.getByTestId('project-summary-loading')).toBeOnTheScreen();
    expect(screen.queryByTestId('project-summary-total')).not.toBeOnTheScreen();

    await act(async () => release({ body: (summaryReply(zeroSummary()) as { body: unknown }).body }));
    expect(await screen.findByTestId('project-summary-total')).toHaveTextContent('0 items');
    expect(screen.getByTestId('project-summary-empty')).toHaveTextContent('No tasks yet. Counts are zero, not an error.');
    for (const status of PROJECT_PROGRESS_STATUSES) {
      expect(screen.getByTestId(`project-summary-status-${status}`)).toHaveTextContent(/0\s+\/\s+0%/);
    }
    expect(screen.queryByText(/NaN|Infinity/)).not.toBeOnTheScreen();
  });

  it('uses the returned percentages without forcing rounded values to add to 100%', async () => {
    await openSummary([summaryReply(thirds())]);
    await screen.findByTestId('project-summary-total');

    expect(screen.getByTestId('project-summary-status-BACKLOG')).toHaveTextContent(/1\s+\/\s+33\.33%/);
    expect(screen.getByTestId('project-summary-status-TO_DO')).toHaveTextContent(/1\s+\/\s+33\.33%/);
    expect(screen.getByTestId('project-summary-status-IN_PROGRESS')).toHaveTextContent(/1\s+\/\s+33\.33%/);
    expect(screen.getByTestId('project-summary-status-CANCELLED')).toHaveTextContent(/0\s+\/\s+0%/);
  });

  it('can show an archived member project as read-only', async () => {
    const { fetchMock } = await openSummary([summaryReply(summaryOf())], summaryUrl(), [], PROJECT_ID);
    await screen.findByTestId('project-summary-total');

    expect(screen.getByTestId('project-summary-archived')).toHaveTextContent(
      'Archived project · Read only. The Owner can restore it to allow changes.',
    );
    expect(callsFor(fetchMock, ARCHIVED_PROJECTS_QUERY)).toHaveLength(1);
  });

  it('includes cancelled items and sends a selected status to the existing backlog with subtasks included', async () => {
    const backlogItems = [
      {
        id: 'task-24', readableId: 'TES-24', title: 'Launch checklist', status: 'IN_PROGRESS', priority: 'MEDIUM',
        storyPoints: null, boardId: BOARD_ID, column: { name: 'In progress' },
      },
      {
        id: 'task-33', readableId: 'TES-33', title: 'Update guide', status: 'IN_PROGRESS', priority: null,
        storyPoints: null, boardId: BOARD_ID, column: { name: 'In progress' },
      },
    ];
    const { fetchMock, router } = await openSummary(
      [summaryReply(canceledSummary()), summaryReply(canceledSummary())],
      summaryUrl(),
      [backlogReply({ items: backlogItems, totalCount: 2 })],
    );
    await screen.findByTestId('project-summary-total');
    expect(screen.getByTestId('project-summary-status-CANCELLED')).toHaveTextContent(/1\s+\/\s+7\.69%/);

    await fireEvent.press(screen.getByTestId('project-summary-status-IN_PROGRESS'));
    await waitFor(() => expect(router).toHavePathname(`/projects/${PROJECT_ID}/backlog`));
    expect(await screen.findByTestId('backlog-summary-drilldown')).toHaveTextContent('In progress · 2 items across all boards');
    expect(screen.getByTestId('status-IN_PROGRESS').props.accessibilityState.checked).toBe(true);
    expect(await screen.findByTestId('backlog-item-task-24')).toBeOnTheScreen();
    const backlogCalls = callsFor(fetchMock, BACKLOG_QUERY);
    expect(backlogCalls).toHaveLength(1);
    expect(backlogCalls[0].variables).toEqual({
      projectId: PROJECT_ID,
      where: { status: { in: ['IN_PROGRESS'] } },
      page: 1,
      pageSize: 20,
    });
    expect(backlogCalls[0].query).not.toContain('parentTaskId');

    await fireEvent.press(screen.getByTestId('back-to-summary'));
    await waitFor(() => expect(router).toHavePathname(summaryUrl()));
    await waitFor(() => expect(callsFor(fetchMock, PROJECT_SUMMARY_QUERY)).toHaveLength(2));
  });

  it('shows an initial error with retry, and keeps the last good totals visible after a refresh fails', async () => {
    const { fetchMock } = await openSummary([
      { body: gqlError('INTERNAL', 'Server error') },
      summaryReply(summaryOf()),
      'network-error',
      summaryReply(canceledSummary()),
    ]);
    expect(await screen.findByTestId('project-summary-error')).toHaveTextContent(/load the summary/);
    await fireEvent.press(screen.getByTestId('project-summary-retry'));
    expect(await screen.findByTestId('project-summary-total')).toHaveTextContent('12 items');

    await pullToRefresh();
    expect(await screen.findByTestId('project-summary-stale')).toHaveTextContent(/Couldn't refresh/);
    expect(screen.getByTestId('project-summary-total')).toHaveTextContent('12 items');
    await fireEvent.press(screen.getByTestId('project-summary-refresh'));
    expect(await screen.findByTestId('project-summary-total')).toHaveTextContent('13 items');
    expect(screen.queryByTestId('project-summary-stale')).not.toBeOnTheScreen();
    expect(callsFor(fetchMock, PROJECT_SUMMARY_QUERY)).toHaveLength(4);
  });

  it('refreshes on return and when the app returns to the foreground', async () => {
    const changed = canceledSummary();
    const { fetchMock, router } = await openSummary([
      summaryReply(summaryOf()),
      summaryReply(changed),
      summaryReply(changed),
    ]);
    await screen.findByTestId('project-summary-total');

    await act(async () => appRouter.push(`/boards/${BOARD_ID}`));
    await act(async () => appRouter.back());
    await waitFor(() => expect(callsFor(fetchMock, PROJECT_SUMMARY_QUERY)).toHaveLength(2));
    expect(await screen.findByTestId('project-summary-total')).toHaveTextContent('13 items');

    await backToForeground();
    await waitFor(() => expect(callsFor(fetchMock, PROJECT_SUMMARY_QUERY)).toHaveLength(3));
    expect(router).toHavePathname(summaryUrl());
  });

  it('does not show one project’s summary while the selected project is changing', async () => {
    let release!: (reply: { body: unknown }) => void;
    const pending = new Promise<{ body: unknown }>((resolve) => (release = resolve));
    const otherSummary = summaryOf({ projectId: OTHER_PROJECT, totalCount: 1, subtaskCount: 0 });
    const { fetchMock, router } = await openSummary([summaryReply(summaryOf()), pending]);
    await screen.findByTestId('project-summary-total');

    await act(async () => appRouter.replace(summaryUrl(OTHER_PROJECT)));
    await waitFor(() => expect(router).toHavePathname(summaryUrl(OTHER_PROJECT)));
    expect(screen.queryByTestId('project-summary-total')).not.toBeOnTheScreen();
    expect(screen.getByTestId('project-summary-loading')).toBeOnTheScreen();

    await act(async () => release({ body: (summaryReply(otherSummary) as { body: unknown }).body }));
    expect(await screen.findByTestId('project-summary-total')).toHaveTextContent('1 item');
    expect(screen.getByTestId('project-summary-subtitle')).toHaveTextContent('Other Project · All boards');
    expect(callsFor(fetchMock, PROJECT_SUMMARY_QUERY).map((call) => call.variables.projectId)).toEqual([
      PROJECT_ID,
      OTHER_PROJECT,
    ]);
  });
});
