import { router as appRouter } from 'expo-router';
import { act, fireEvent, screen, waitFor, within } from 'expo-router/testing-library';
import { AppState, BackHandler, StyleSheet } from 'react-native';

import { PROJECTS_QUERY, type ProjectNode } from '../src/api/boards';
import { SCHEDULE_QUERY, type ProjectScheduleNode, type ScheduleTaskNode } from '../src/api/schedule';
import { setSession } from '../src/auth/session';
import {
  DAY_COLUMN,
  LOADING_TIMELINE,
  NO_SCHEDULED_TASKS,
  TIMELINE_LOAD_FAILED,
  TIMELINE_REFRESHED,
  TIMELINE_REFRESH_FAILED,
  WEEK_COLUMN,
  chartRange,
  dayNumber,
  formatDayRange,
  initialFirstDay,
  linkPath,
  linkPoints,
  shortDates,
  spokenDates,
  taskSpan,
  timelineRows,
  toProjectTimeline,
} from '../src/domain/timeline';
import type { ColumnCategory } from '../src/domain/models';
import { API_URL, BOARD_ID, PROJECTS, PROJECT_ID, gqlError } from '../test-utils/fakeBackend';
import { meResponse, renderApp, storedSession } from '../test-utils/renderApp';
import { resetSecureStore } from '../test-utils/secureStoreMock';

jest.mock('expo-secure-store', () => require('../test-utils/secureStoreMock'));

const OTHER_BOARD = '01a18766-48b5-7fb8-a04c-13e1bf648d99';
const OTHER_PROJECT = PROJECTS[0].id;
const idOf = (n: number) => `01a18766-8315-7c9c-90fd-5657de97${String(n).padStart(4, '0')}`;
const iso = (day: string | null) => (day ? `${day}T00:00:00Z` : null);

const task = (
  n: number,
  title: string,
  start: string | null,
  due: string | null,
  { status = 'TO_DO' as ColumnCategory, boardId = BOARD_ID, parent = null as number | null } = {},
): ScheduleTaskNode => ({
  id: idOf(n),
  readableId: `TES-${n}`,
  title,
  status,
  startDate: iso(start),
  dueDate: iso(due),
  boardId,
  parentTaskId: parent === null ? null : idOf(parent),
  assignees: [],
});

const T18 = task(18, 'Approve scope', '2026-12-07', '2026-12-08');
const T24 = task(24, 'Launch checklist', '2026-12-09', '2026-12-11', { status: 'IN_PROGRESS', boardId: OTHER_BOARD });
const T31 = task(31, 'Release review', '2026-12-14', '2026-12-15');
const T33 = task(33, 'Update project guide', null, null);
const link = (from: ScheduleTaskNode, to: ScheduleTaskNode) => ({ blockingTaskId: from.id, blockedTaskId: to.id });

/** The design's timeline: TES-18 → TES-24 → TES-31, and TES-33 without dates. Backlog order. */
const schedule = (
  tasks: ScheduleTaskNode[] = [T24, T18, T31, T33],
  dependencies = [link(T18, T24), link(T24, T31)],
  projectId = PROJECT_ID,
): ProjectScheduleNode => ({ projectId, tasks, dependencies });

const projects = (): ProjectNode[] =>
  PROJECTS.map((p) =>
    p.id === PROJECT_ID ? { ...p, name: 'Website redesign', role: 'READER' } : { ...p, name: 'Mobile app', role: 'WRITER' },
  );

type Answer = { body: unknown; status?: number } | 'network-error' | Promise<{ body: unknown; status?: number }>;
const answer = (s: ProjectScheduleNode): Answer => ({ body: { data: { schedule: s } } });

/** Answers by query: `projects` always lists the user's projects; each `schedule` takes the next answer. */
function backend(schedules: Answer[], projectList = projects()) {
  const queue = [...schedules];
  const fetchMock = jest.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as { query: string };
    const respond = (payload: unknown, status = 200) => ({
      ok: status < 400,
      status,
      text: async () => JSON.stringify(payload),
    });
    if (body.query === PROJECTS_QUERY) return respond({ data: { projects: projectList } });
    if (body.query === SCHEDULE_QUERY) {
      const next = queue.shift();
      if (next === undefined) throw new Error('unexpected schedule request');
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

const scheduleCalls = (fetchMock: jest.Mock) =>
  fetchMock.mock.calls
    .map(([, init]) => JSON.parse((init as RequestInit).body as string) as { query: string; variables: unknown })
    .filter((b) => b.query === SCHEDULE_QUERY);

const timelineUrl = (projectId = PROJECT_ID) => `/projects/${projectId}/timeline`;

async function openTimeline(schedules: Answer[], url = timelineUrl()) {
  resetSecureStore(storedSession());
  const { fetchMock, queue } = backend(schedules);
  const router = await renderApp(url);
  return { router, fetchMock, queue };
}

const hidden = { includeHiddenElements: true };
const styleOf = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID, hidden).props.style);
const subtitle = () => screen.getByTestId('timeline-subtitle');
const rowIds = () => screen.queryAllByTestId(/^timeline-row-/).map((r) => (r.props.accessibilityLabel as string).split(' ')[0]);

async function pullToRefresh() {
  const { refreshControl } = screen.getByTestId('timeline-screen-scroll').props as {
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

// Only the clock is fixed (5 Dec 2026, the design's week); timers run as usual.
const TODAY = new Date(2026, 11, 5, 10, 30);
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

/** Where the chart's drawn range starts for the design data: a week before today (5 Dec). */
const RANGE_START = dayNumber('2026-11-28');
const xOf = (day: string) => (dayNumber(day) - RANGE_START) * DAY_COLUMN;

describe('Opening the timeline', () => {
  it('is reached from the project workspace and reads that project’s schedule with its id', async () => {
    const { router, fetchMock } = await openTimeline([answer(schedule())], `/projects/${PROJECT_ID}`);
    await fireEvent.press(await screen.findByTestId('project-timeline-button'));
    await waitFor(() => expect(router).toHavePathname(timelineUrl()));

    expect(await screen.findByTestId('timeline-chart')).toBeOnTheScreen();
    const calls = scheduleCalls(fetchMock);
    expect(calls).toHaveLength(1);
    expect(calls[0].variables).toEqual({ projectId: PROJECT_ID });
    expect(calls[0].query).toContain('schedule(projectId: $projectId)');
    expect(screen.getByRole('header', { name: 'Project timeline' })).toBeOnTheScreen();
    expect(subtitle()).toHaveTextContent('Website redesign · 5–11 Dec 2026');
  });

  it('shows “Loading saved dates and dependencies…” and no bar until the backend answers', async () => {
    let release!: (a: { body: unknown }) => void;
    await openTimeline([new Promise((resolve) => (release = resolve))]);

    expect(await screen.findByText(LOADING_TIMELINE)).toBeOnTheScreen();
    expect(screen.queryByTestId('timeline-chart')).not.toBeOnTheScreen();
    expect(screen.queryByText(NO_SCHEDULED_TASKS)).not.toBeOnTheScreen();

    await act(async () => release({ body: { data: { schedule: schedule() } } }));
    expect(await screen.findByTestId('timeline-chart')).toBeOnTheScreen();
    expect(screen.queryByText(LOADING_TIMELINE)).not.toBeOnTheScreen();
  });
});

describe('Saved dates on the chart', () => {
  it('draws each task from its saved start to its saved due day, both included, rows by start date', async () => {
    await openTimeline([answer(schedule())]);
    await screen.findByTestId('timeline-chart');

    // Backlog order was TES-24, TES-18, …; rows go by first saved day. TES-33 has no row.
    expect(rowIds()).toEqual(['TES-18', 'TES-24', 'TES-31']);
    // 7–8 Dec: two whole day columns, starting on the 7th.
    const bar18 = styleOf(`timeline-bar-shape-${T18.id}`);
    const target18 = styleOf(`timeline-bar-${T18.id}`);
    expect(target18.left + bar18.left).toBe(xOf('2026-12-07') + 1);
    expect(bar18.width).toBe(2 * DAY_COLUMN - 2);
    // 9–11 Dec: three days.
    expect(styleOf(`timeline-bar-shape-${T24.id}`).width).toBe(3 * DAY_COLUMN - 2);
    expect(screen.getByTestId(`timeline-row-${T24.id}`)).toHaveProp(
      'accessibilityLabel',
      'TES-24 Launch checklist, 9 Dec to 11 Dec, In progress, blocked by TES-18, blocks TES-31',
    );
  });

  it('draws a one-day task as one day: same start and due day', async () => {
    const sameDay = task(40, 'Sign off', '2026-12-10', '2026-12-10');
    await openTimeline([answer(schedule([sameDay], []))]);
    await screen.findByTestId('timeline-chart');

    expect(styleOf(`timeline-bar-shape-${sameDay.id}`).width).toBe(DAY_COLUMN - 2);
    expect(screen.getByTestId(`timeline-row-${sameDay.id}`).props.accessibilityLabel).toContain('10 Dec, one day');
  });

  it('marks a due-date-only task with a diamond on its due day and a start-only task with an open bar', async () => {
    const dueOnly = task(33, 'Deadline only', null, '2026-12-11');
    const startOnly = task(34, 'Start only', '2026-12-09', null);
    const none = task(35, 'Update project guide', null, null);
    await openTimeline([answer(schedule([dueOnly, startOnly, none], []))]);
    await screen.findByTestId('timeline-chart');

    // The diamond is centred on the 11th; nothing is drawn as if a start date were saved.
    const marker = styleOf(`timeline-bar-${dueOnly.id}`);
    expect(marker.left + marker.width / 2).toBe(xOf('2026-12-11') + DAY_COLUMN / 2);
    expect(screen.getByTestId(`timeline-due-marker-${dueOnly.id}`, hidden)).toBeOnTheScreen();
    expect(screen.queryByTestId(`timeline-bar-shape-${dueOnly.id}`, hidden)).not.toBeOnTheScreen();
    expect(within(screen.getByTestId(`timeline-row-${dueOnly.id}`)).getByText('Due 11 Dec')).toBeOnTheScreen();

    // From the saved start to the edge of the view (the 11th), labelled “No due date”.
    const open = screen.getByTestId(`timeline-open-bar-${startOnly.id}`, hidden);
    expect(StyleSheet.flatten(open.props.style).width).toBe(3 * DAY_COLUMN - 2);
    expect(within(open).getByText('No due date', hidden)).toBeOnTheScreen();
    expect(within(screen.getByTestId(`timeline-row-${startOnly.id}`)).getByText('Start 9 Dec')).toBeOnTheScreen();

    expect(screen.getByText('◆ Due date only · Dashed bar: start only')).toBeOnTheScreen();
    expect(screen.queryByTestId(`timeline-row-${none.id}`)).not.toBeOnTheScreen();
  });

  it('shows done and cancelled tasks as such, and subtasks with their parent', async () => {
    const done = task(41, 'Old work', '2026-12-07', '2026-12-07', { status: 'DONE' });
    const cancelled = task(42, 'Dropped work', '2026-12-08', '2026-12-08', { status: 'CANCELLED' });
    const sub = task(43, 'Child work', '2026-12-09', '2026-12-10', { parent: 18 });
    await openTimeline([answer(schedule([T18, done, cancelled, sub], []))]);
    await screen.findByTestId('timeline-chart');

    expect(within(screen.getByTestId(`timeline-row-${done.id}`)).getByText('TES-41 · Done')).toBeOnTheScreen();
    expect(within(screen.getByTestId(`timeline-row-${cancelled.id}`)).getByText('TES-42 · Cancelled')).toBeOnTheScreen();
    expect(within(screen.getByTestId(`timeline-row-${sub.id}`)).getByText('↳ TES-43')).toBeOnTheScreen();
    expect(screen.getByTestId(`timeline-row-${sub.id}`).props.accessibilityLabel).toContain('subtask of TES-18');

    await fireEvent.press(screen.getByTestId(`timeline-row-${sub.id}`));
    expect(await screen.findByTestId('timeline-preview-status')).toHaveTextContent('To do · Subtask of TES-18');
  });

  it('reads the saved days the same in every time zone (calendar days, not moments)', () => {
    const timeline = toProjectTimeline(
      schedule([task(1, 'A', '2026-12-31', '2027-01-01'), { ...task(2, 'B', null, null), dueDate: '2026-12-05T00:00:00Z' }], []),
    );
    expect(timeline.tasks[0]).toMatchObject({ startDate: '2026-12-31', dueDate: '2027-01-01' });
    expect(timeline.tasks[1]).toMatchObject({ startDate: null, dueDate: '2026-12-05' });
    expect(taskSpan(timeline.tasks[0])).toEqual([dayNumber('2026-12-31'), dayNumber('2027-01-01')]);
    expect(shortDates(timeline.tasks[0])).toBe('31 Dec – 1 Jan');
    expect(spokenDates(timeline.tasks[1])).toBe('due 5 Dec, no start date');
    expect(formatDayRange(dayNumber('2026-12-28'), dayNumber('2027-01-03'))).toBe('28 Dec 2026 – 3 Jan 2027');
    // Day numbers are UTC: one apart whatever the phone's zone or a daylight-saving change.
    expect(dayNumber('2026-03-30') - dayNumber('2026-03-29')).toBe(1);
    expect(dayNumber('2026-11-02') - dayNumber('2026-11-01')).toBe(1);
  });

  it('never changes a saved date: the rows keep exactly the backend’s days', () => {
    const timeline = toProjectTimeline(schedule());
    const { dated, undated } = timelineRows(timeline);
    expect(dated.map((t) => [t.readableId, t.startDate, t.dueDate])).toEqual([
      ['TES-18', '2026-12-07', '2026-12-08'],
      ['TES-24', '2026-12-09', '2026-12-11'],
      ['TES-31', '2026-12-14', '2026-12-15'],
    ]);
    expect(undated.map((t) => t.readableId)).toEqual(['TES-33']);
    // The view opens on today's week when work is planned in it, otherwise the next saved day.
    expect(initialFirstDay(dated, dayNumber('2026-12-05'))).toBe(dayNumber('2026-12-05'));
    expect(initialFirstDay(dated, dayNumber('2026-11-01'))).toBe(dayNumber('2026-12-07'));
    expect(chartRange(dated, dayNumber('2026-12-05'), dayNumber('2026-12-05'), 7, 'days')).toEqual([
      dayNumber('2026-11-28'),
      dayNumber('2026-12-22'),
    ]);
  });
});

describe('Dependencies', () => {
  it('draws each arrow from the blocking task’s end into the blocked task’s start, across rows', async () => {
    await openTimeline([answer(schedule())]);
    await screen.findByTestId('timeline-chart');

    const arrow = screen.getByTestId(`timeline-link-${T18.id}-${T24.id}`, hidden);
    // Row 0 (TES-18) ends on the 8th; row 1 (TES-24) starts on the 9th.
    const from = { x: xOf('2026-12-07') + 1 + 2 * DAY_COLUMN - 2, y: 28 };
    const to = { x: xOf('2026-12-09') + 1, y: 28 + 56 };
    // Drawn as thin lines along each step of the route (no chart-sized canvas: see the next test).
    const points = linkPoints(from, to);
    expect(points[0]).toEqual(from);
    expect(points[points.length - 1]).toEqual(to);
    expect(screen.getByTestId(`timeline-link-${T18.id}-${T24.id}-step-${points.length - 2}`, hidden)).toBeOnTheScreen();
    expect(screen.queryByTestId(`timeline-link-${T18.id}-${T24.id}-step-${points.length - 1}`, hidden)).toBeNull();
    points.slice(1).forEach((q, i) => {
      const p = points[i];
      const line = StyleSheet.flatten(within(arrow).getByTestId(`${arrow.props.testID}-step-${i}`, hidden).props.style);
      expect(line.left).toBe(Math.min(p.x, q.x) - 0.75);
      expect(line.top).toBe(Math.min(p.y, q.y) - 0.75);
      expect(line.width).toBe(Math.abs(q.x - p.x) + 1.5);
      expect(line.height).toBe(Math.abs(q.y - p.y) + 1.5);
    });
    expect(screen.getByTestId(`timeline-link-${T24.id}-${T31.id}`, hidden)).toBeOnTheScreen();
    // Never the other way round, and never one that isn't in the response.
    expect(screen.queryByTestId(`timeline-link-${T24.id}-${T18.id}`, hidden)).not.toBeOnTheScreen();
    expect(screen.queryByTestId(`timeline-link-${T18.id}-${T31.id}`, hidden)).not.toBeOnTheScreen();
    expect(screen.getByText('Bars = saved planned dates · Arrows = finish-to-start links')).toBeOnTheScreen();
  });

  it('goes round between the rows when the blocked task starts before the blocking one ends', () => {
    const path = linkPath({ x: 100, y: 28 }, { x: 60, y: 140 });
    expect(path).toBe('M100 28 H106 V112 H54 V140 H60');
    expect(linkPath({ x: 100, y: 140 }, { x: 60, y: 28 })).toBe('M100 140 H106 V56 H54 V28 H60');
  });

  it('opens a large project without drawing the chart into one SVG canvas', async () => {
    // A real workspace: 47 tasks over two months. One SVG the size of that chart is a bitmap too
    // large for Android to allocate, which crashed the app when the timeline opened.
    const day = (offset: number) => new Date(Date.UTC(2026, 10, 2 + offset)).toISOString().slice(0, 10);
    const many = Array.from({ length: 47 }, (_, i) => task(100 + i, `Task ${i}`, day(i), day(i + 2)));
    const links = many.slice(1).map((t, i) => link(many[i], t));
    await openTimeline([answer(schedule(many, links))]);
    await screen.findByTestId('timeline-chart');

    expect(screen.getByTestId(`timeline-link-${many[0].id}-${many[1].id}`, hidden)).toBeOnTheScreen();
    // Small icons may use SVG; nothing in the chart may (its size grows with the project).
    const svgSizes: number[] = [];
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (!node || typeof node !== 'object') return;
      const { type, props, children } = node as { type?: string; props?: Record<string, unknown>; children?: unknown };
      if (type === 'RNSVGSvgView') {
        const style = StyleSheet.flatten(props?.style as object) as { width?: number; height?: number } | undefined;
        svgSizes.push(Number(props?.bbWidth ?? style?.width ?? 0), Number(props?.bbHeight ?? style?.height ?? 0));
      }
      walk(children);
    };
    walk(screen.toJSON());
    expect(Math.max(0, ...svgSizes)).toBeLessThanOrEqual(48);
  });

  it('keeps links with undated tasks understandable without drawing them on a date', async () => {
    await openTimeline([answer(schedule([T18, T31, T33], [link(T33, T31), link(T18, T31)]))]);
    await screen.findByTestId('timeline-chart');

    expect(screen.queryByTestId(`timeline-link-${T33.id}-${T31.id}`, hidden)).not.toBeOnTheScreen();
    expect(screen.getByTestId(`timeline-link-${T18.id}-${T31.id}`, hidden)).toBeOnTheScreen();
    expect(screen.getByTestId('timeline-undated-links')).toHaveTextContent(
      '1 link involves a task without dates. Open a task to see its links.',
    );

    // From the dated side: the preview lists the undated prerequisite.
    await fireEvent.press(screen.getByTestId(`timeline-row-${T31.id}`));
    expect(await screen.findByTestId(`timeline-blocked-by-${T33.id}`)).toHaveTextContent(/Blocked by TES-33/);
    expect(screen.getByTestId(`timeline-blocked-by-${T33.id}`)).toHaveTextContent(/Update project guide · No dates/);
    await fireEvent.press(screen.getByTestId('back-to-timeline'));

    // From the undated side: its card says what it blocks.
    await fireEvent.press(await screen.findByTestId('timeline-view-undated'));
    expect(screen.getByTestId(`timeline-undated-${T33.id}`)).toHaveTextContent(/Blocks TES-31/);
  });
});

describe('Opening a task', () => {
  it('shows the task’s saved dates and prerequisite from its bar, then opens the existing task screen', async () => {
    const { router } = await openTimeline([answer(schedule())]);
    await screen.findByTestId('timeline-chart');

    await fireEvent.press(screen.getByTestId(`timeline-bar-${T24.id}`, hidden));
    expect(await screen.findByRole('header', { name: 'Launch checklist' })).toBeOnTheScreen();
    expect(screen.getByTestId('timeline-preview-subtitle')).toHaveTextContent('TES-24 · Website redesign');
    expect(screen.getByTestId('timeline-preview-start')).toHaveTextContent('9 Dec 2026');
    expect(screen.getByTestId('timeline-preview-due')).toHaveTextContent('11 Dec 2026');
    expect(screen.getByTestId(`timeline-blocked-by-${T18.id}`)).toHaveTextContent(/Blocked by TES-18.*Approve scope · 7–8 Dec/);

    // Open prerequisite, then back to the chart where it was.
    await fireEvent.press(within(screen.getByTestId(`timeline-blocked-by-${T18.id}`)).getByRole('button'));
    expect(await screen.findByRole('header', { name: 'Approve scope' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('back-to-timeline'));
    expect(await screen.findByTestId('timeline-chart')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId(`timeline-row-${T24.id}`));
    await fireEvent.press(await screen.findByTestId('timeline-open-task'));
    await waitFor(() => expect(router).toHavePathname(`/tasks/${T24.id}`));
    expect(router).toHaveSearchParams({ taskId: T24.id, boardId: OTHER_BOARD });
  });

  it('keeps the range when going back from a task, also with Android’s back button', async () => {
    const backListeners: (() => boolean)[] = [];
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_, listener) => {
      backListeners.push(listener as () => boolean);
      return { remove: () => backListeners.splice(backListeners.indexOf(listener as () => boolean), 1) };
    });
    await openTimeline([answer(schedule())]);
    await screen.findByTestId('timeline-chart');
    await fireEvent.press(screen.getByTestId('timeline-next'));
    expect(subtitle()).toHaveTextContent('Website redesign · 12–18 Dec 2026');

    await fireEvent.press(screen.getByTestId(`timeline-row-${T31.id}`));
    await screen.findByTestId('timeline-preview');
    await act(async () => {
      backListeners[backListeners.length - 1]();
    });
    expect(await screen.findByTestId('timeline-chart')).toBeOnTheScreen();
    expect(subtitle()).toHaveTextContent('Website redesign · 12–18 Dec 2026');
  });
});

describe('Exploring the time range', () => {
  it('moves the view a week with Previous and Next, back with Today, and by swiping', async () => {
    await openTimeline([answer(schedule())]);
    await screen.findByTestId('timeline-chart');

    // TES-31 (14–15 Dec) is after the view: a “later” arrow at its row brings it in.
    expect(screen.getByTestId(`timeline-later-${T31.id}`)).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('timeline-next'));
    expect(subtitle()).toHaveTextContent('Website redesign · 12–18 Dec 2026');
    expect(screen.queryByTestId(`timeline-later-${T31.id}`)).not.toBeOnTheScreen();
    expect(screen.getByTestId(`timeline-earlier-${T18.id}`)).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('timeline-previous'));
    await fireEvent.press(screen.getByTestId('timeline-previous'));
    expect(subtitle()).toHaveTextContent('Website redesign · 28 Nov – 4 Dec 2026');
    await fireEvent.press(screen.getByTestId('timeline-today'));
    expect(subtitle()).toHaveTextContent('Website redesign · 5–11 Dec 2026');

    // Swiping four columns to the right and letting go: TES-18 (7–8 Dec) is now before the view.
    const dates = screen.getByTestId('timeline-dates');
    await fireEvent(dates, 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: xOf('2026-12-09'), y: 0 } } });
    expect(subtitle()).toHaveTextContent('Website redesign · 9–15 Dec 2026');

    await fireEvent.press(screen.getByTestId(`timeline-earlier-${T18.id}`));
    expect(subtitle()).toHaveTextContent('Website redesign · 7–13 Dec 2026');
  });

  it('groups days into weeks starting on Monday without changing any date', async () => {
    await openTimeline([answer(schedule())]);
    await screen.findByTestId('timeline-chart');

    await fireEvent.press(screen.getByTestId('timeline-scale'));
    await fireEvent.press(screen.getByTestId('timeline-scale-weeks'));
    expect(screen.getByTestId('timeline-scale')).toHaveTextContent('Scale: Weeks');
    // The week of the 5th starts on Monday 30 Nov; four weeks are in view.
    expect(subtitle()).toHaveTextContent('Website redesign · November 2026 – December 2026');
    expect(screen.getByTestId(`timeline-column-${dayNumber('2026-12-07')}`, hidden)).toHaveTextContent('7 Dec');
    // Same saved days: 7–8 Dec is two days of a week column.
    expect(styleOf(`timeline-bar-shape-${T18.id}`).width).toBe(2 * (WEEK_COLUMN / 7) - 2);
    await fireEvent.press(screen.getByTestId('timeline-next'));
    expect(subtitle()).toHaveTextContent('Website redesign · December 2026 – January 2027');
    expect(screen.getByText('Swipe the date area to explore more weeks.')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('timeline-scale'));
    await fireEvent.press(screen.getByTestId('timeline-scale-days'));
    expect(subtitle()).toHaveTextContent('Website redesign · 28 Dec 2026 – 3 Jan 2027');
  });

  it('keeps every row in the page’s vertical scroll, each one selectable', async () => {
    const many = Array.from({ length: 12 }, (_, i) => task(50 + i, `Task ${i + 1}`, '2026-12-07', '2026-12-09'));
    await openTimeline([answer(schedule(many, []))]);
    await screen.findByTestId('timeline-chart');

    const page = screen.getByTestId('timeline-screen-scroll');
    expect(within(page).getAllByTestId(/^timeline-row-/)).toHaveLength(12);
    await fireEvent.press(screen.getByTestId(`timeline-bar-${many[11].id}`, hidden));
    expect(await screen.findByRole('header', { name: 'Task 12' })).toBeOnTheScreen();
  });
});

describe('Empty and undated', () => {
  it('says there is no scheduled work when the project has no tasks, and offers its tasks', async () => {
    const { router } = await openTimeline([answer(schedule([], []))]);

    expect(await screen.findByText(NO_SCHEDULED_TASKS)).toBeOnTheScreen();
    expect(screen.queryByTestId('timeline-view-undated')).not.toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('timeline-view-tasks'));
    await waitFor(() => expect(router).toHavePathname(`/projects/${PROJECT_ID}/backlog`));
  });

  it('lists tasks without dates instead of calling the project empty', async () => {
    const { router } = await openTimeline([answer(schedule([T33], []))]);

    expect(await screen.findByText(NO_SCHEDULED_TASKS)).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('timeline-view-undated'));
    expect(screen.getByText('1 task has no planned dates yet.')).toBeOnTheScreen();
    const card = screen.getByTestId(`timeline-undated-${T33.id}`);
    expect(card).toHaveTextContent(/TES-33 · Update project guide/);
    expect(card).toHaveTextContent(/Start date and due date: Not set/);

    await fireEvent.press(screen.getByTestId(`timeline-undated-open-${T33.id}`));
    await waitFor(() => expect(router).toHavePathname(`/tasks/${T33.id}`));
  });

  it('offers “View undated tasks (1)” under the chart', async () => {
    await openTimeline([answer(schedule())]);
    expect(await screen.findByTestId('timeline-view-undated')).toHaveTextContent('View undated tasks (1)');
    await fireEvent.press(screen.getByTestId('timeline-view-undated'));
    await fireEvent.press(screen.getByTestId('back-to-timeline'));
    expect(await screen.findByTestId('timeline-chart')).toBeOnTheScreen();
  });
});

describe('Errors', () => {
  it('shows the error and Try again when nothing could be read, then loads on retry', async () => {
    const { fetchMock } = await openTimeline([{ body: { message: 'boom' }, status: 500 }, answer(schedule())]);

    expect(await screen.findByTestId('timeline-error')).toHaveTextContent(TIMELINE_LOAD_FAILED);
    expect(screen.queryByText(NO_SCHEDULED_TASKS)).not.toBeOnTheScreen();
    expect(screen.queryByTestId('timeline-chart')).not.toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('timeline-retry'));
    expect(await screen.findByTestId('timeline-chart')).toBeOnTheScreen();
    expect(scheduleCalls(fetchMock)).toHaveLength(2);
  });

  it('says so for a connection error', async () => {
    await openTimeline(['network-error']);
    expect(await screen.findByTestId('timeline-error')).toHaveTextContent(/Check your connection/);
  });

  it('says so for a GraphQL error, without showing it as an empty project', async () => {
    await openTimeline([{ body: gqlError('INTERNAL', 'Unexpected') }]);
    expect(await screen.findByTestId('timeline-error')).toHaveTextContent(TIMELINE_LOAD_FAILED);
    expect(screen.queryByText(NO_SCHEDULED_TASKS)).not.toBeOnTheScreen();
  });

  it('shows “Project unavailable” for NOT_FOUND and nothing of the project', async () => {
    await openTimeline([{ body: gqlError('NOT_FOUND', `Project '${PROJECT_ID}' was not found.`) }]);
    expect(await screen.findByRole('header', { name: 'Project unavailable' })).toBeOnTheScreen();
    expect(screen.queryByText('Approve scope')).not.toBeOnTheScreen();
  });

  it('clears the shown schedule when access is removed while it is open', async () => {
    await openTimeline([answer(schedule()), { body: gqlError('NOT_FOUND', 'Project was not found.') }]);
    await screen.findByTestId('timeline-chart');

    await pullToRefresh();
    expect(await screen.findByRole('header', { name: 'Your project access has changed' })).toBeOnTheScreen();
    expect(screen.queryByTestId('timeline-chart')).not.toBeOnTheScreen();
    expect(screen.queryByText('Approve scope')).not.toBeOnTheScreen();
  });

  it('hides the timeline and asks to log in again when the session has expired', async () => {
    await openTimeline([answer(schedule()), { body: gqlError('AUTH_NOT_AUTHENTICATED', 'The current user is not authorized.') }]);
    await screen.findByTestId('timeline-chart');

    await pullToRefresh();
    expect(await screen.findByRole('header', { name: 'Your session has expired' })).toBeOnTheScreen();
    expect(screen.queryByText('Approve scope')).not.toBeOnTheScreen();
  });
});

describe('Keeping the timeline up to date', () => {
  it('refreshes on pull-to-refresh and keeps the last chart, marked, when a refresh fails', async () => {
    const { fetchMock } = await openTimeline([answer(schedule()), answer(schedule()), 'network-error']);
    await screen.findByTestId('timeline-chart');

    await pullToRefresh();
    expect(await screen.findByText(TIMELINE_REFRESHED)).toBeOnTheScreen();
    expect(scheduleCalls(fetchMock)).toHaveLength(2);

    await pullToRefresh();
    expect(await screen.findByTestId('timeline-stale')).toHaveTextContent(TIMELINE_REFRESH_FAILED);
    expect(screen.getByTestId(`timeline-row-${T18.id}`)).toBeOnTheScreen();
    expect(screen.queryByText(TIMELINE_REFRESHED)).not.toBeOnTheScreen();
  });

  it('shows “Timeline refreshed” on the view it refreshed, not after moving to another one', async () => {
    await openTimeline([answer(schedule()), answer(schedule())]);
    await screen.findByTestId('timeline-chart');
    await pullToRefresh();
    expect(await screen.findByText(TIMELINE_REFRESHED)).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('timeline-view-undated'));
    expect(screen.queryByText(TIMELINE_REFRESHED)).not.toBeOnTheScreen();
  });

  it('reads the saved dates again after a task’s dates were changed, keeping the view', async () => {
    const moved = { ...T24, startDate: iso('2026-12-10'), dueDate: iso('2026-12-12') };
    const { router } = await openTimeline([answer(schedule()), answer(schedule([moved, T18, T31, T33]))]);
    await screen.findByTestId('timeline-chart');
    await fireEvent.press(screen.getByTestId('timeline-next'));

    // To the task (its schedule is edited there), then back.
    await act(async () => appRouter.push(`/tasks/${T24.id}?boardId=${OTHER_BOARD}`));
    await waitFor(() => expect(router).toHavePathname(`/tasks/${T24.id}`));
    await act(async () => appRouter.back());

    expect(await screen.findByText(TIMELINE_REFRESHED)).toBeOnTheScreen();
    expect(subtitle()).toHaveTextContent('Website redesign · 12–18 Dec 2026');
    const bar = styleOf(`timeline-bar-shape-${T24.id}`);
    expect(styleOf(`timeline-bar-${T24.id}`).left + bar.left).toBe(xOf('2026-12-10') + 1);
    expect(screen.getByTestId(`timeline-row-${T24.id}`).props.accessibilityLabel).toContain('10 Dec to 12 Dec');
  });

  it('shows a dependency added elsewhere, and a new task, after coming back', async () => {
    const created = task(60, 'New task', '2026-12-08', '2026-12-09');
    await openTimeline([
      answer(schedule()),
      answer(schedule([T24, T18, T31, T33, created], [link(T18, T24), link(T24, T31), link(T18, T31)])),
    ]);
    await screen.findByTestId('timeline-chart');
    expect(screen.queryByTestId(`timeline-link-${T18.id}-${T31.id}`, hidden)).not.toBeOnTheScreen();

    await act(async () => appRouter.push(`/tasks/${T31.id}/dependencies?boardId=${BOARD_ID}`));
    await act(async () => appRouter.back());

    expect(await screen.findByTestId(`timeline-link-${T18.id}-${T31.id}`, hidden)).toBeOnTheScreen();
    expect(screen.getByTestId(`timeline-row-${created.id}`)).toBeOnTheScreen();
  });

  it('reads again when the app comes back to the foreground, without polling', async () => {
    const { fetchMock, queue } = await openTimeline([answer(schedule()), answer(schedule([T18], []))]);
    await screen.findByTestId('timeline-chart');
    expect(scheduleCalls(fetchMock)).toHaveLength(1);

    await backToForeground();
    await waitFor(() => expect(rowIds()).toEqual(['TES-18']));
    expect(scheduleCalls(fetchMock)).toHaveLength(2);
    expect(queue).toHaveLength(0);
  });

  it('never shows one project’s tasks on another project’s timeline', async () => {
    let release!: (a: { body: unknown }) => void;
    const other = schedule([task(70, 'Other project task', '2026-12-07', '2026-12-08')], [], OTHER_PROJECT);
    const { router, fetchMock } = await openTimeline([
      answer(schedule()),
      new Promise((resolve) => (release = resolve)),
    ]);
    await screen.findByTestId('timeline-chart');

    await act(async () => appRouter.replace(timelineUrl(OTHER_PROJECT)));
    await waitFor(() => expect(router).toHavePathname(timelineUrl(OTHER_PROJECT)));
    expect(scheduleCalls(fetchMock)[1].variables).toEqual({ projectId: OTHER_PROJECT });
    expect(screen.queryByText('Approve scope')).not.toBeOnTheScreen();
    expect(await screen.findByText(LOADING_TIMELINE)).toBeOnTheScreen();

    await act(async () => release({ body: { data: { schedule: other } } }));
    expect(await screen.findByText('Other project task')).toBeOnTheScreen();
    expect(screen.queryByText('Approve scope')).not.toBeOnTheScreen();
  });
});
