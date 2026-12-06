import { router as appRouter } from 'expo-router';
import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library';
import { AppState } from 'react-native';

import { PROJECTS_QUERY, type ProjectNode } from '../src/api/boards';
import { FORECAST_QUERY, type ProjectForecastNode } from '../src/api/forecast';
import { setSession } from '../src/auth/session';
import {
  CALCULATING_FORECAST,
  ESTIMATE_INCOMPLETE,
  FINISH_IN_PAST,
  FORECAST_EXPLANATION,
  FORECAST_LOAD_FAILED,
  FORECAST_OFFLINE,
  FORECAST_REFRESHED,
  FORECAST_REFRESH_FAILED,
  FORECAST_UPDATED,
  NO_REMAINING_WORK,
  PLANNED_FINISH_LABEL,
  forecastToday,
  msUntilNextLocalDay,
  toProjectForecast,
} from '../src/domain/forecast';
import { API_URL, BOARD_ID, PROJECTS, PROJECT_ID, gqlError } from '../test-utils/fakeBackend';
import { meResponse, renderApp, storedSession } from '../test-utils/renderApp';
import { resetSecureStore } from '../test-utils/secureStoreMock';

jest.mock('expo-secure-store', () => require('../test-utils/secureStoreMock'));

const OTHER_BOARD = '01a18766-48b5-7fb8-a04c-13e1bf648d99';
const OTHER_PROJECT = PROJECTS[0].id;
const idOf = (n: number) => `01a18766-8315-7c9c-90fd-5657de97${String(n).padStart(4, '0')}`;
const iso = (day: string) => `${day}T00:00:00Z`;
const ref = (n: number, title: string, boardId = BOARD_ID) => ({ id: idOf(n), readableId: `TES-${n}`, title, boardId });

/**
 * The backend's own example (docs/api/forecast.md, “Response”), today December 12: TES-2 due today,
 * TES-3 overdue, TES-4 blocked by TES-2 with a 3-day overlap, and the estimate TES-4's due date.
 */
const TES2 = ref(2, 'Build login page');
const TES3 = ref(3, 'Set up CI pipeline', OTHER_BOARD);
const TES4 = ref(4, 'Write API tests');
const TES6 = ref(6, 'Write release notes');
const CONFLICT_ID = `${TES2.id}-${TES4.id}`;

const calculated = (overrides: Partial<ProjectForecastNode> = {}): ProjectForecastNode => ({
  status: 'CALCULATED',
  plannedFinishDate: iso('2026-12-16'),
  finishTask: TES4,
  remainingTaskCount: 4,
  incompleteReason: null,
  warnings: ['OVERDUE_TASKS', 'DEPENDENCY_CONFLICTS'],
  missingDueDateCount: 0,
  missingDueDateTasks: [],
  overdueCount: 1,
  overdueTasks: [{ ...TES3, dueDate: iso('2026-12-10') }],
  dependencyConflicts: [
    {
      blockingTask: { ...TES2, dueDate: iso('2026-12-12') },
      blockedTask: { ...TES4, startDate: iso('2026-12-10') },
      overlapDays: 3,
    },
  ],
  ...overrides,
});

const incomplete = (overrides: Partial<ProjectForecastNode> = {}): ProjectForecastNode =>
  calculated({
    status: 'INCOMPLETE',
    plannedFinishDate: null,
    finishTask: null,
    remainingTaskCount: 5,
    incompleteReason: 'MISSING_DUE_DATE',
    missingDueDateCount: 1,
    missingDueDateTasks: [TES6],
    ...overrides,
  });

const noWork = (): ProjectForecastNode => ({
  status: 'NO_REMAINING_WORK',
  plannedFinishDate: null,
  finishTask: null,
  remainingTaskCount: 0,
  incompleteReason: null,
  warnings: [],
  missingDueDateCount: 0,
  missingDueDateTasks: [],
  overdueCount: 0,
  overdueTasks: [],
  dependencyConflicts: [],
});

const projects = (): ProjectNode[] =>
  PROJECTS.map((p) =>
    p.id === PROJECT_ID ? { ...p, name: 'Website redesign', role: 'READER' } : { ...p, name: 'Mobile app', role: 'WRITER' },
  );

type Answer = { body: unknown; status?: number } | 'network-error' | Promise<{ body: unknown; status?: number }>;
const answer = (forecast: ProjectForecastNode, projectId = PROJECT_ID): Answer => ({
  body: { data: { projectSummary: { projectId, forecast } } },
});

/** Answers by query: `projects` always lists the user's projects; each forecast takes the next answer. */
function backend(forecasts: Answer[]) {
  const queue = [...forecasts];
  const fetchMock = jest.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as { query: string };
    const respond = (payload: unknown, status = 200) => ({
      ok: status < 400,
      status,
      text: async () => JSON.stringify(payload),
    });
    if (body.query === PROJECTS_QUERY) return respond({ data: { projects: projects() } });
    if (body.query === FORECAST_QUERY) {
      const next = queue.shift();
      if (next === undefined) throw new Error('unexpected forecast request');
      if (next === 'network-error') throw new TypeError('Network request failed');
      const resolved = await next;
      return respond(resolved.body, resolved.status);
    }
    if (body.query.includes('me {') || body.query.includes('query Me')) return respond(meResponse().body);
    return respond({ data: null, errors: [{ message: 'Not part of this test' }] });
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return { fetchMock, queue };
}

const forecastCalls = (fetchMock: jest.Mock) =>
  fetchMock.mock.calls
    .map(([, init]) => JSON.parse((init as RequestInit).body as string) as { query: string; variables: Record<string, unknown> })
    .filter((b) => b.query === FORECAST_QUERY);

const forecastUrl = (projectId = PROJECT_ID) => `/projects/${projectId}/forecast`;

async function openForecast(forecasts: Answer[], url = forecastUrl()) {
  resetSecureStore(storedSession());
  const { fetchMock, queue } = backend(forecasts);
  const router = await renderApp(url);
  return { router, fetchMock, queue };
}

async function pullToRefresh() {
  const { refreshControl } = screen.getByTestId('forecast-screen-scroll').props as {
    refreshControl: { props: { onRefresh: () => void } };
  };
  await act(async () => {
    refreshControl.props.onRefresh();
  });
}

const appStateListeners = new Set<(state: string) => void>();
async function backToForeground() {
  await act(async () => {
    appStateListeners.forEach((l) => l('background'));
    appStateListeners.forEach((l) => l('active'));
  });
}

/** Goes to another screen of the app (where something is saved) and comes back. */
async function visitAndReturn(path: string) {
  await act(async () => appRouter.push(path));
  await act(async () => appRouter.back());
}

/** Every text on the screen that matches: none may name the estimate as more than it is. */
const textsMatching = (pattern: RegExp) => screen.queryAllByText(pattern, { includeHiddenElements: true });

// Only the clock is fixed (12 Dec 2026, 10:42 on the phone, the backend example's day); timers run as usual.
const TODAY = new Date(2026, 11, 12, 10, 42);
beforeEach(() => {
  jest.useFakeTimers({
    now: TODAY,
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
    ],
  });
  process.env.EXPO_PUBLIC_API_URL = API_URL;
  setSession(null);
  appStateListeners.clear();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    const handler = listener as (state: string) => void;
    appStateListeners.add(handler);
    return { remove: () => appStateListeners.delete(handler) } as ReturnType<typeof AppState.addEventListener>;
  });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('Asking the backend for the forecast', () => {
  it('is reached from the project workspace and asks projectSummary.forecast with that project’s id', async () => {
    const { router, fetchMock } = await openForecast([answer(calculated())], `/projects/${PROJECT_ID}`);
    await fireEvent.press(await screen.findByTestId('project-forecast-button'));
    await waitFor(() => expect(router).toHavePathname(forecastUrl()));

    expect(await screen.findByTestId('forecast-calculated')).toBeOnTheScreen();
    const calls = forecastCalls(fetchMock);
    expect(calls).toHaveLength(1);
    expect(calls[0].variables).toEqual({ projectId: PROJECT_ID, today: '2026-12-12T00:00:00Z' });
    expect(calls[0].query).toContain('projectSummary(projectId: $projectId)');
    expect(calls[0].query).toContain('forecast(today: $today)');
    expect(screen.getByRole('header', { name: 'Project summary' })).toBeOnTheScreen();
    expect(screen.getByTestId('forecast-subtitle')).toHaveTextContent('Website redesign · Finish forecast');
  });

  it('sends the phone’s own calendar day as midnight UTC, also late in the evening', async () => {
    jest.setSystemTime(new Date(2026, 11, 7, 23, 50));
    const { fetchMock } = await openForecast([answer(calculated())]);
    await screen.findByTestId('forecast-calculated');
    expect(forecastCalls(fetchMock)[0].variables.today).toBe('2026-12-07T00:00:00Z');
  });

  it('builds `today` from the local day’s parts, never shifting it through UTC', () => {
    // The first and last minutes of the local 7 Dec: in any zone other than UTC, one of them is
    // another day in UTC (what toISOString() would send); `today` is 7 Dec for both.
    const first = new Date(2026, 11, 7, 0, 1);
    const last = new Date(2026, 11, 7, 23, 59);
    expect(forecastToday(first)).toBe('2026-12-07T00:00:00Z');
    expect(forecastToday(last)).toBe('2026-12-07T00:00:00Z');
    if (first.getTimezoneOffset() !== 0) {
      expect([first, last].some((d) => d.toISOString().slice(0, 10) !== '2026-12-07')).toBe(true);
    }
  });

  it('asks again when the next local day begins, so the overdue flags follow the viewer’s today', () => {
    expect(msUntilNextLocalDay(new Date(2026, 11, 7, 23, 59, 0))).toBe(61_000);
    expect(msUntilNextLocalDay(new Date(2026, 11, 7, 0, 0, 0))).toBe(86_401_000);
  });
});

describe('CALCULATED', () => {
  it('shows “Planned finish (from saved due dates)” with the backend’s day and the task due then', async () => {
    const { router } = await openForecast([answer(calculated())]);

    expect(await screen.findByText(PLANNED_FINISH_LABEL)).toBeOnTheScreen();
    expect(screen.getByTestId('forecast-finish-date')).toHaveTextContent('16 Dec 2026');
    expect(screen.getByTestId('forecast-basis')).toHaveTextContent(/Not a delivery promise/);
    expect(screen.getByTestId('forecast-basis')).toHaveTextContent(/4 remaining tasks of the whole project/);
    expect(screen.getByTestId('forecast-last-calculated')).toHaveTextContent('Last calculated: Today, 10:42');
    expect(screen.getByTestId('forecast-finish-task')).toHaveTextContent(/TES-4 · Write API tests/);
    expect(screen.queryByText(ESTIMATE_INCOMPLETE)).not.toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('forecast-finish-task-open'));
    await waitFor(() => expect(router).toHavePathname(`/tasks/${TES4.id}`));
    expect(router).toHaveSearchParams({ taskId: TES4.id, boardId: BOARD_ID });
  });

  it('reads the planned finish as the saved calendar day, never through the phone’s time zone', async () => {
    // Read as its first 10 characters: the same day west of UTC, where new Date() would say 17 Dec.
    const node = { projectId: PROJECT_ID, forecast: calculated({ plannedFinishDate: iso('2026-12-18') }) };
    expect(toProjectForecast(node).plannedFinishDate).toBe('2026-12-18');
    await openForecast([answer(calculated({ plannedFinishDate: '2026-12-18T00:00:00+07:00' }))]);
    expect(await screen.findByTestId('forecast-finish-date')).toHaveTextContent('18 Dec 2026');
  });

  it('never calls the estimate a delivery date, a guarantee, a prediction or a deadline', async () => {
    await openForecast([answer(calculated())]);
    await screen.findByTestId('forecast-calculated');
    await fireEvent.press(screen.getByTestId('forecast-how-calculated'));

    expect(screen.getByTestId('forecast-explanation')).toHaveTextContent(FORECAST_EXPLANATION);
    expect(textsMatching(/delivery date|guarantee|predict|deadline|will finish|completion date/i)).toHaveLength(0);
    expect(textsMatching(/not a delivery promise/i).length).toBeGreaterThan(0);
  });

  it('shows a planned finish in the past with “Overdue, needs replanning”, its date unchanged', async () => {
    // Today 17 Dec: the backend's own example without TES-6.
    jest.setSystemTime(new Date(2026, 11, 17, 9, 0));
    await openForecast([
      answer(
        calculated({
          warnings: ['PLANNED_FINISH_IN_PAST', 'OVERDUE_TASKS', 'DEPENDENCY_CONFLICTS'],
          overdueCount: 2,
          overdueTasks: [
            { ...TES3, dueDate: iso('2026-12-10') },
            { ...TES4, dueDate: iso('2026-12-16') },
          ],
        }),
      ),
    ]);

    expect(await screen.findByTestId('forecast-finish-in-past')).toHaveTextContent(new RegExp(`^${FINISH_IN_PAST}`));
    expect(screen.getByTestId('forecast-finish-date')).toHaveTextContent('16 Dec 2026');
    expect(screen.getByTestId('forecast-overdue')).toHaveTextContent(/2 overdue tasks/);
  });

  it('shows no warning section when the backend sends no warnings', async () => {
    await openForecast([
      answer(calculated({ warnings: [], overdueCount: 0, overdueTasks: [], dependencyConflicts: [] })),
    ]);
    await screen.findByTestId('forecast-calculated');
    expect(screen.queryByTestId('forecast-warnings')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('forecast-finish-in-past')).not.toBeOnTheScreen();
  });
});

describe('INCOMPLETE', () => {
  it('shows “Estimate incomplete”, the count and the tasks without due dates, and no date', async () => {
    const seven = ref(7, 'Plan launch');
    const { router } = await openForecast([
      answer(incomplete({ missingDueDateCount: 2, missingDueDateTasks: [TES6, seven] })),
    ]);

    expect(await screen.findByTestId('forecast-incomplete-status')).toHaveTextContent(ESTIMATE_INCOMPLETE);
    expect(screen.getByTestId('forecast-missing-count')).toHaveTextContent(/^2 remaining tasks have no due date\./);
    expect(screen.getByTestId(`forecast-missing-${TES6.id}`)).toHaveTextContent(/TES-6 · Write release notes/);
    expect(screen.getByTestId(`forecast-missing-${seven.id}`)).toHaveTextContent(/TES-7 · Plan launch/);
    expect(screen.queryByTestId('forecast-finish-date')).not.toBeOnTheScreen();
    expect(screen.queryByText(PLANNED_FINISH_LABEL)).not.toBeOnTheScreen();
    expect(textsMatching(/16 Dec 2026/)).toHaveLength(0);

    await fireEvent.press(screen.getByTestId(`forecast-missing-${TES6.id}-open`));
    await waitFor(() => expect(router).toHavePathname(`/tasks/${TES6.id}`));
  });

  it('ignores a date the backend didn’t calculate, even if one were sent', () => {
    const node = { projectId: PROJECT_ID, forecast: incomplete({ plannedFinishDate: iso('2026-12-16'), finishTask: TES4 }) };
    const forecast = toProjectForecast(node);
    expect(forecast.plannedFinishDate).toBeNull();
    expect(forecast.finishTask).toBeNull();
  });

  it('still shows the backend’s warnings while incomplete', async () => {
    await openForecast([answer(incomplete())]);
    await screen.findByTestId('forecast-incomplete');
    expect(screen.getByTestId('forecast-overdue')).toBeOnTheScreen();
    expect(screen.getByTestId('forecast-conflicts')).toBeOnTheScreen();
  });
});

describe('NO_REMAINING_WORK', () => {
  it('says no work is left, with no date (not today, not an old due date)', async () => {
    const { router } = await openForecast([answer(noWork())]);

    expect(await screen.findByTestId('forecast-no-work-status')).toHaveTextContent(NO_REMAINING_WORK);
    expect(screen.queryByTestId('forecast-finish-date')).not.toBeOnTheScreen();
    expect(textsMatching(/Dec 2026/)).toHaveLength(0);
    expect(screen.queryByTestId('forecast-warnings')).not.toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('forecast-view-tasks'));
    await waitFor(() => expect(router).toHavePathname(`/projects/${PROJECT_ID}/backlog`));
  });
});

describe('Warnings', () => {
  it('lists overdue tasks with their saved due dates, each to open', async () => {
    const { router } = await openForecast([answer(calculated())]);

    const overdue = await screen.findByTestId('forecast-overdue');
    expect(overdue).toHaveTextContent(/1 overdue task/);
    const card = screen.getByTestId(`forecast-overdue-${TES3.id}`);
    expect(card).toHaveTextContent(/TES-3 · Set up CI pipeline/);
    expect(card).toHaveTextContent(/Due 10 Dec 2026/);
    // Due today isn't overdue: the backend didn't list TES-2, and the app adds nothing.
    expect(screen.queryByTestId(`forecast-overdue-${TES2.id}`)).not.toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId(`forecast-overdue-${TES3.id}-open`));
    await waitFor(() => expect(router).toHavePathname(`/tasks/${TES3.id}`));
    expect(router).toHaveSearchParams({ taskId: TES3.id, boardId: OTHER_BOARD });
  });

  it('shows each dependency conflict with the backend’s overlap days, and opens either task by id', async () => {
    const { router } = await openForecast([answer(calculated())]);

    const conflict = await screen.findByTestId(`forecast-conflict-${CONFLICT_ID}`);
    expect(screen.getByTestId('forecast-conflicts')).toHaveTextContent(/1 dependency conflict/);
    expect(conflict).toHaveTextContent(/TES-4 overlaps TES-2 by 3 days\./);
    expect(conflict).toHaveTextContent(/TES-4 starts 10 Dec 2026 · TES-2 is due 12 Dec 2026/);

    await fireEvent.press(screen.getByTestId(`forecast-conflict-${CONFLICT_ID}-blocking`));
    await waitFor(() => expect(router).toHavePathname(`/tasks/${TES2.id}`));
  });

  it('never moves the planned finish because of a conflict: it stays the backend’s date', async () => {
    await openForecast([answer(calculated())]);
    await screen.findByTestId(`forecast-conflict-${CONFLICT_ID}`);
    // TES-4 starts 3 days before TES-2 is done; the estimate stays its saved due date, 16 Dec.
    expect(screen.getByTestId('forecast-finish-date')).toHaveTextContent('16 Dec 2026');
  });

  it('says “1 day” for a one-day overlap', async () => {
    const one = calculated();
    one.dependencyConflicts[0] = { ...one.dependencyConflicts[0], overlapDays: 1 };
    await openForecast([answer(one)]);
    expect(await screen.findByTestId(`forecast-conflict-${CONFLICT_ID}`)).toHaveTextContent(/by 1 day\./);
  });
});

describe('Loading and errors', () => {
  it('shows “Calculating the project forecast…” and no result, not even “No remaining work”, until the answer', async () => {
    let release!: (a: { body: unknown }) => void;
    await openForecast([new Promise((resolve) => (release = resolve))]);

    expect(await screen.findByText(CALCULATING_FORECAST)).toBeOnTheScreen();
    expect(screen.queryByText(NO_REMAINING_WORK)).not.toBeOnTheScreen();
    expect(screen.queryByTestId('forecast-finish-date')).not.toBeOnTheScreen();

    await act(async () => release(answer(calculated()) as { body: unknown }));
    expect(await screen.findByTestId('forecast-finish-date')).toHaveTextContent('16 Dec 2026');
  });

  it('shows the error and Try again when nothing could be calculated, then loads on retry', async () => {
    const { fetchMock } = await openForecast([{ body: { message: 'boom' }, status: 500 }, answer(noWork())]);

    expect(await screen.findByTestId('forecast-error')).toHaveTextContent(FORECAST_LOAD_FAILED);
    expect(screen.queryByText(NO_REMAINING_WORK)).not.toBeOnTheScreen();
    expect(screen.queryByText(ESTIMATE_INCOMPLETE)).not.toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('forecast-retry'));
    expect(await screen.findByTestId('forecast-no-work-status')).toBeOnTheScreen();
    expect(forecastCalls(fetchMock)).toHaveLength(2);
  });

  it('says so for a connection error', async () => {
    await openForecast(['network-error']);
    expect(await screen.findByTestId('forecast-error')).toHaveTextContent(FORECAST_OFFLINE);
  });

  it('shows a GraphQL error as an error, not as an incomplete or empty forecast', async () => {
    await openForecast([{ body: gqlError('INTERNAL', 'Unexpected') }]);
    expect(await screen.findByTestId('forecast-error')).toHaveTextContent(FORECAST_LOAD_FAILED);
    expect(screen.queryByText(ESTIMATE_INCOMPLETE)).not.toBeOnTheScreen();
    expect(screen.queryByText(NO_REMAINING_WORK)).not.toBeOnTheScreen();
  });

  it('shows an answer it can’t read (unknown status) as an error, never as a forecast', async () => {
    await openForecast([answer(calculated({ status: 'SOMETHING_NEW' }))]);
    expect(await screen.findByTestId('forecast-error')).toHaveTextContent(FORECAST_LOAD_FAILED);
    expect(screen.queryByTestId('forecast-finish-date')).not.toBeOnTheScreen();
  });

  it('shows “Project unavailable” for NOT_FOUND and nothing of the project', async () => {
    await openForecast([{ body: gqlError('NOT_FOUND', `Project '${PROJECT_ID}' was not found.`) }]);
    expect(await screen.findByRole('header', { name: 'Project unavailable' })).toBeOnTheScreen();
    expect(screen.queryByTestId('forecast-error')).not.toBeOnTheScreen();
  });

  it('clears the shown forecast when access is removed while it is open', async () => {
    await openForecast([answer(calculated()), { body: gqlError('NOT_FOUND', 'Project was not found.') }]);
    await screen.findByTestId('forecast-calculated');

    await pullToRefresh();
    expect(await screen.findByRole('header', { name: 'Your project access has changed' })).toBeOnTheScreen();
    expect(screen.queryByTestId('forecast-finish-date')).not.toBeOnTheScreen();
    expect(screen.queryByText(/Write API tests/)).not.toBeOnTheScreen();
  });

  it('hides the forecast and asks to log in again when the session has expired', async () => {
    await openForecast([answer(calculated()), { body: gqlError('AUTH_NOT_AUTHENTICATED', 'The current user is not authorized.') }]);
    await screen.findByTestId('forecast-calculated');

    await pullToRefresh();
    expect(await screen.findByRole('header', { name: 'Your session has expired' })).toBeOnTheScreen();
    expect(screen.queryByTestId('forecast-finish-date')).not.toBeOnTheScreen();
  });
});

describe('Keeping the forecast up to date', () => {
  it('refreshes with Refresh forecast; a failed refresh keeps the last result, marked, with its own time', async () => {
    const { fetchMock } = await openForecast([answer(calculated()), answer(calculated()), 'network-error', answer(calculated())]);
    await screen.findByTestId('forecast-calculated');

    await fireEvent.press(screen.getByTestId('forecast-refresh'));
    expect(await screen.findByText(FORECAST_REFRESHED)).toBeOnTheScreen();

    jest.setSystemTime(new Date(2026, 11, 12, 11, 5));
    await pullToRefresh();
    expect(await screen.findByTestId('forecast-stale')).toHaveTextContent(FORECAST_REFRESH_FAILED);
    expect(screen.getByTestId('forecast-finish-date')).toHaveTextContent('16 Dec 2026');
    expect(screen.getByTestId('forecast-last-calculated')).toHaveTextContent('Last calculated: Today, 10:42');
    expect(screen.queryByText(FORECAST_REFRESHED)).not.toBeOnTheScreen();
    expect(screen.getByTestId('forecast-refresh')).toHaveTextContent('Try again');

    await fireEvent.press(screen.getByTestId('forecast-refresh'));
    await waitFor(() => expect(screen.queryByTestId('forecast-stale')).not.toBeOnTheScreen());
    expect(screen.getByTestId('forecast-last-calculated')).toHaveTextContent('Last calculated: Today, 11:05');
    expect(forecastCalls(fetchMock)).toHaveLength(4);
  });

  it('asks again after a task’s due date was changed, and shows the new result', async () => {
    const { fetchMock } = await openForecast([
      answer(incomplete()),
      answer(calculated({ plannedFinishDate: iso('2026-12-21'), finishTask: TES6, remainingTaskCount: 5 })),
    ]);
    await screen.findByTestId('forecast-incomplete');

    await fireEvent.press(screen.getByTestId(`forecast-missing-${TES6.id}-open`));
    await visitAndReturn(`/tasks/${TES6.id}/schedule?boardId=${BOARD_ID}`);
    await act(async () => appRouter.back());

    expect(await screen.findByText(FORECAST_UPDATED)).toBeOnTheScreen();
    expect(screen.getByTestId('forecast-finish-date')).toHaveTextContent('21 Dec 2026');
    expect(screen.getByTestId('forecast-finish-task')).toHaveTextContent(/TES-6 · Write release notes/);
    expect(forecastCalls(fetchMock).length).toBeGreaterThanOrEqual(2);
  });

  it('asks again after a status change: a task moved to done stops counting', async () => {
    await openForecast([answer(incomplete()), answer(calculated())]);
    await screen.findByTestId('forecast-incomplete');

    await visitAndReturn(`/tasks/${TES6.id}/status?boardId=${BOARD_ID}`);
    expect(await screen.findByTestId('forecast-calculated')).toBeOnTheScreen();
    expect(screen.queryByText(ESTIMATE_INCOMPLETE)).not.toBeOnTheScreen();
  });

  it('asks again after a subtask was created: a task without a due date makes it incomplete', async () => {
    await openForecast([answer(calculated()), answer(incomplete())]);
    await screen.findByTestId('forecast-calculated');

    await visitAndReturn(`/tasks/${TES4.id}/subtask?boardId=${BOARD_ID}`);
    expect(await screen.findByTestId('forecast-incomplete-status')).toHaveTextContent(ESTIMATE_INCOMPLETE);
    expect(screen.queryByTestId('forecast-finish-date')).not.toBeOnTheScreen();
  });

  it('asks again after a dependency was added, showing the new conflict', async () => {
    await openForecast([answer(calculated({ warnings: ['OVERDUE_TASKS'], dependencyConflicts: [] })), answer(calculated())]);
    await screen.findByTestId('forecast-calculated');
    expect(screen.queryByTestId('forecast-conflicts')).not.toBeOnTheScreen();

    await visitAndReturn(`/tasks/${TES4.id}/dependencies?boardId=${BOARD_ID}`);
    expect(await screen.findByTestId(`forecast-conflict-${CONFLICT_ID}`)).toBeOnTheScreen();
    expect(screen.getByTestId('forecast-finish-date')).toHaveTextContent('16 Dec 2026');
  });

  it('asks again when the app comes back to the foreground, with the new local day, without polling', async () => {
    const { fetchMock, queue } = await openForecast([answer(calculated()), answer(noWork())]);
    await screen.findByTestId('forecast-calculated');
    expect(forecastCalls(fetchMock)).toHaveLength(1);

    jest.setSystemTime(new Date(2026, 11, 13, 8, 0));
    await backToForeground();
    expect(await screen.findByTestId('forecast-no-work-status')).toBeOnTheScreen();
    const calls = forecastCalls(fetchMock);
    expect(calls).toHaveLength(2);
    expect(calls[1].variables.today).toBe('2026-12-13T00:00:00Z');
    expect(queue).toHaveLength(0);
  });

  it('never shows one project’s forecast on another project’s screen', async () => {
    let release!: (a: { body: unknown }) => void;
    const { router, fetchMock } = await openForecast([answer(calculated()), new Promise((resolve) => (release = resolve))]);
    await screen.findByTestId('forecast-calculated');

    await act(async () => appRouter.replace(forecastUrl(OTHER_PROJECT)));
    await waitFor(() => expect(router).toHavePathname(forecastUrl(OTHER_PROJECT)));
    expect(forecastCalls(fetchMock)[1].variables.projectId).toBe(OTHER_PROJECT);
    expect(screen.queryByTestId('forecast-finish-date')).not.toBeOnTheScreen();
    expect(await screen.findByText(CALCULATING_FORECAST)).toBeOnTheScreen();

    await act(async () => release(answer(noWork(), OTHER_PROJECT) as { body: unknown }));
    expect(await screen.findByTestId('forecast-no-work-status')).toBeOnTheScreen();
    expect(screen.getByTestId('forecast-subtitle')).toHaveTextContent('Mobile app · Finish forecast');
  });

  it('never shows an answer for another project as this one’s', async () => {
    await openForecast([answer(calculated(), OTHER_PROJECT)]);
    expect(await screen.findByTestId('forecast-error')).toBeOnTheScreen();
    expect(screen.queryByTestId('forecast-finish-date')).not.toBeOnTheScreen();
  });
});
