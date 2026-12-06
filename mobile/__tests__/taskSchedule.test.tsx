import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library';
import { BackHandler } from 'react-native';

import type { ProjectNode, TaskNode } from '../src/api/boards';
import { UPDATE_TASK_MUTATION } from '../src/api/tasks';
import { setSession } from '../src/auth/session';
import { DUE_BEFORE_START } from '../src/domain/editTask';
import { toDateKey } from '../src/domain/format';
import {
  DATES_CLEARED,
  DATES_WILL_BE_REMOVED,
  DISCARD_SCHEDULE,
  SCHEDULE_HINT,
  SCHEDULE_READER_VIEW,
  SCHEDULE_SAVED,
  SCHEDULE_SAVE_FAILED,
  formatScheduleDate,
  scheduleChanges,
  scheduleFromTask,
  validateSchedule,
} from '../src/domain/taskSchedule';
import {
  API_URL,
  BOARD_ID,
  COLUMNS,
  type FakeResponse,
  PROJECT_ID,
  PROJECT_MEMBERS,
  boardResponse,
  gqlError,
  mockFetch,
  projectsResponse,
  taskNode,
} from '../test-utils/fakeBackend';
import { meResponse, renderApp, storedSession } from '../test-utils/renderApp';
import { resetSecureStore } from '../test-utils/secureStoreMock';

jest.mock('expo-secure-store', () => require('../test-utils/secureStoreMock'));

// The platform picker shows one button; pressing it picks whatever day the test set last, as a
// local-midnight Date, which is what the native pickers return.
let mockPickedDate = new Date(2026, 11, 7);
jest.mock('@react-native-community/datetimepicker', () => {
  const React = jest.requireActual('react');
  const { Pressable, Text: RNText } = jest.requireActual('react-native');
  const Picker = ({ onChange, testID }: { onChange: (e: { type: string }, d: Date) => void; testID?: string }) =>
    React.createElement(
      Pressable,
      { testID, onPress: () => onChange({ type: 'set' }, mockPickedDate) },
      React.createElement(RNText, null, 'Pick date'),
    );
  return { __esModule: true, default: Picker, DateTimePickerAndroid: { open: jest.fn() } };
});

const TASK_ID = '01a18766-8315-7c9c-90fd-5657de973424';
const DEC_7 = '2026-12-07T00:00:00Z';
const DEC_11 = '2026-12-11T00:00:00Z';

/** TES-24 as the backend returns it: 7 Dec to 11 Dec 2026. */
const savedTask = (overrides: Partial<TaskNode> = {}) =>
  taskNode({
    id: TASK_ID,
    number: 24,
    readableId: 'TES-24',
    title: 'Prepare launch checklist',
    startDate: DEC_7,
    dueDate: DEC_11,
    columnId: COLUMNS[0].id,
    status: 'BACKLOG',
    column: { id: COLUMNS[0].id, name: 'Backlog', category: 'BACKLOG' },
    assignees: [],
    ...overrides,
  });

const project = (role: string): ProjectNode => ({
  id: PROJECT_ID,
  name: 'Test Project',
  role,
  boards: [{ id: BOARD_ID, name: 'Test Board' }],
  projectMembers: PROJECT_MEMBERS,
});

/** What reading the task costs: the board with its tasks, then the user's projects (role). */
const taskResponses = (node: TaskNode = savedTask(), role = 'WRITER'): FakeResponse[] => [
  boardResponse([node]),
  projectsResponse([project(role)]),
];
const updated = (node: TaskNode): FakeResponse => ({ body: { data: { updateTask: node } } });

type Sent = { query: string; variables: { input: Record<string, unknown> } };
const updateCalls = (fetchMock: jest.Mock): Sent[] =>
  fetchMock.mock.calls
    .map(([, init]) => JSON.parse((init as RequestInit).body as string) as Sent)
    .filter((b) => b.query === UPDATE_TASK_MUTATION);

const detailsUrl = `/tasks/${TASK_ID}?boardId=${BOARD_ID}`;
const scheduleUrl = `/tasks/${TASK_ID}/schedule?boardId=${BOARD_ID}`;

async function open(url: string, ...responses: FakeResponse[]) {
  resetSecureStore(storedSession());
  const fetchMock = mockFetch(meResponse(), ...responses);
  const router = await renderApp(url);
  return { router, fetchMock };
}

/** Task details first, then Task schedule from its button, as a user gets there. */
async function openFromDetails(role = 'WRITER', node = savedTask(), ...extra: FakeResponse[]) {
  const opened = await open(detailsUrl, ...taskResponses(node, role), ...taskResponses(node, role), ...extra);
  await fireEvent.press(await screen.findByTestId('schedule-button'));
  await screen.findByTestId('task-schedule-screen');
  return opened;
}

async function pick(field: 'schedule-start-date' | 'schedule-due-date', date: Date) {
  mockPickedDate = date;
  await fireEvent.press(screen.getByTestId(field));
  await fireEvent.press(screen.getByTestId(`${field}-picker`));
  await fireEvent.press(screen.getByTestId(`${field}-done`));
}

async function clear(field: 'schedule-start-date' | 'schedule-due-date') {
  await fireEvent.press(screen.getByTestId(field));
  await fireEvent.press(screen.getByTestId(`${field}-clear`));
}

beforeEach(() => {
  process.env.EXPO_PUBLIC_API_URL = API_URL;
  setSession(null);
});
afterEach(() => jest.restoreAllMocks());

describe('Task schedule: viewing the saved days', () => {
  it('opens from Task details and shows the saved start and due days, as in the design', async () => {
    const { router } = await openFromDetails();

    expect(router).toHavePathname(`/tasks/${TASK_ID}/schedule`);
    expect(screen.getByRole('header', { name: 'Task schedule' })).toBeOnTheScreen();
    expect(screen.getByTestId('schedule-task')).toHaveTextContent('TES-24 · Prepare launch checklist');
    expect(screen.getByTestId('schedule-start-date')).toHaveTextContent('7 Dec 2026');
    expect(screen.getByTestId('schedule-due-date')).toHaveTextContent('11 Dec 2026');
    expect(screen.getByText(SCHEDULE_HINT)).toBeOnTheScreen();
    expect(screen.getByTestId('schedule-save')).toBeDisabled();
    expect(screen.getByTestId('schedule-clear')).toBeOnTheScreen();
  });

  it('shows an unset day as Not set', async () => {
    await open(scheduleUrl, ...taskResponses(savedTask({ startDate: null, dueDate: null })));
    expect(await screen.findByTestId('schedule-start-date')).toHaveTextContent('Not set');
    expect(screen.getByTestId('schedule-due-date')).toHaveTextContent('Not set');
  });
});

describe('Task schedule: saving', () => {
  it('saves a new start day with updateTask, sending only that date, and shows the backend’s answer', async () => {
    const { fetchMock } = await open(scheduleUrl, ...taskResponses(), updated(savedTask({ startDate: '2026-12-08T00:00:00Z' })));
    await screen.findByTestId('schedule-start-date');

    await pick('schedule-start-date', new Date(2026, 11, 8));
    expect(screen.getByTestId('schedule-start-date')).toHaveTextContent('8 Dec 2026');
    await fireEvent.press(screen.getByTestId('schedule-save'));

    expect(await screen.findByText(SCHEDULE_SAVED)).toBeOnTheScreen();
    const [call] = updateCalls(fetchMock);
    // The due date is left out, so the backend keeps it.
    expect(call.variables.input).toEqual({ taskId: TASK_ID, startDate: '2026-12-08T00:00:00Z' });
    expect(screen.getByTestId('back-to-task')).toBeOnTheScreen();
    expect(screen.queryByTestId('schedule-save')).not.toBeOnTheScreen();
  });

  it('saves a new due day', async () => {
    const { fetchMock } = await open(scheduleUrl, ...taskResponses(), updated(savedTask({ dueDate: '2026-12-15T00:00:00Z' })));
    await screen.findByTestId('schedule-due-date');

    await pick('schedule-due-date', new Date(2026, 11, 15));
    await fireEvent.press(screen.getByTestId('schedule-save'));

    expect(await screen.findByText(SCHEDULE_SAVED)).toBeOnTheScreen();
    expect(updateCalls(fetchMock)[0].variables.input).toEqual({ taskId: TASK_ID, dueDate: '2026-12-15T00:00:00Z' });
    expect(screen.getByTestId('schedule-due-date')).toHaveTextContent('15 Dec 2026');
  });

  it('saves both days together', async () => {
    const both = savedTask({ startDate: '2026-12-01T00:00:00Z', dueDate: '2026-12-20T00:00:00Z' });
    const { fetchMock } = await open(scheduleUrl, ...taskResponses(), updated(both));
    await screen.findByTestId('schedule-start-date');

    await pick('schedule-start-date', new Date(2026, 11, 1));
    await pick('schedule-due-date', new Date(2026, 11, 20));
    await fireEvent.press(screen.getByTestId('schedule-save'));

    await screen.findByText(SCHEDULE_SAVED);
    expect(updateCalls(fetchMock)[0].variables.input).toEqual({
      taskId: TASK_ID,
      startDate: '2026-12-01T00:00:00Z',
      dueDate: '2026-12-20T00:00:00Z',
    });
  });

  it('accepts the same start and due day: a one-day task', async () => {
    const oneDay = savedTask({ dueDate: DEC_7 });
    const { fetchMock } = await open(scheduleUrl, ...taskResponses(), updated(oneDay));
    await screen.findByTestId('schedule-due-date');

    await pick('schedule-due-date', new Date(2026, 11, 7));
    await fireEvent.press(screen.getByTestId('schedule-save'));

    expect(await screen.findByText(SCHEDULE_SAVED)).toBeOnTheScreen();
    expect(screen.queryByTestId('schedule-due-error')).not.toBeOnTheScreen();
    expect(updateCalls(fetchMock)).toHaveLength(1);
  });

  it('shows the days the backend saved, not the draft', async () => {
    // The backend answers with another day (e.g. someone else's change won): that is what shows.
    await open(scheduleUrl, ...taskResponses(), updated(savedTask({ startDate: '2026-12-09T00:00:00Z' })));
    await screen.findByTestId('schedule-start-date');
    await pick('schedule-start-date', new Date(2026, 11, 8));
    await fireEvent.press(screen.getByTestId('schedule-save'));

    await screen.findByText(SCHEDULE_SAVED);
    expect(screen.getByTestId('schedule-start-date')).toHaveTextContent('9 Dec 2026');
  });

  it('keeps the days and disables Save and Cancel while saving, so it is sent once', async () => {
    resetSecureStore(storedSession());
    let answer!: (value: unknown) => void;
    const ok = (body: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });
    const queue: (() => Promise<unknown>)[] = [
      async () => ok(meResponse().body),
      ...taskResponses().map((r) => async () => ok((r as { body: unknown }).body)),
      () => new Promise((resolve) => (answer = resolve)),
    ];
    const fetchMock = jest.fn(() => queue.shift()!());
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    await renderApp(scheduleUrl);
    await screen.findByTestId('schedule-due-date');

    await pick('schedule-due-date', new Date(2026, 11, 12));
    await fireEvent.press(screen.getByTestId('schedule-save'));
    await fireEvent.press(screen.getByTestId('schedule-save'));

    expect(screen.getByText('Saving…')).toBeOnTheScreen();
    expect(screen.getByTestId('schedule-save')).toBeDisabled();
    expect(screen.getByTestId('schedule-cancel')).toBeDisabled();
    expect(screen.getByTestId('schedule-due-date')).toHaveTextContent('12 Dec 2026');
    expect(updateCalls(fetchMock)).toHaveLength(1);

    await act(async () => answer(ok({ data: { updateTask: savedTask({ dueDate: '2026-12-12T00:00:00Z' }) } })));
    expect(await screen.findByText(SCHEDULE_SAVED)).toBeOnTheScreen();
  });
});

describe('Task schedule: the due day can’t be before the start day', () => {
  it('refuses a due day before the start day without sending anything, keeps both days, and says which to fix', async () => {
    const { fetchMock } = await open(scheduleUrl, ...taskResponses());
    await screen.findByTestId('schedule-due-date');

    // Only the due day changes; it is checked against the saved start day (7 Dec).
    await pick('schedule-due-date', new Date(2026, 11, 6));
    await fireEvent.press(screen.getByTestId('schedule-save'));

    expect(screen.getByTestId('schedule-due-error')).toHaveTextContent(DUE_BEFORE_START);
    expect(screen.getByTestId('schedule-start-date')).toHaveTextContent('7 Dec 2026');
    expect(screen.getByTestId('schedule-due-date')).toHaveTextContent('6 Dec 2026');
    expect(updateCalls(fetchMock)).toHaveLength(0);
  });

  it('also refuses a new start day after the saved due day', async () => {
    const { fetchMock } = await open(scheduleUrl, ...taskResponses());
    await screen.findByTestId('schedule-start-date');

    await pick('schedule-start-date', new Date(2026, 11, 12));
    await fireEvent.press(screen.getByTestId('schedule-save'));

    expect(screen.getByTestId('schedule-due-error')).toHaveTextContent(DUE_BEFORE_START);
    expect(updateCalls(fetchMock)).toHaveLength(0);
  });

  it('the message goes once the days are in order again', async () => {
    await open(scheduleUrl, ...taskResponses());
    await screen.findByTestId('schedule-due-date');
    await pick('schedule-due-date', new Date(2026, 11, 6));
    await fireEvent.press(screen.getByTestId('schedule-save'));

    await pick('schedule-due-date', new Date(2026, 11, 7));

    expect(screen.queryByTestId('schedule-due-error')).not.toBeOnTheScreen();
  });

  it('shows the backend’s BAD_USER_INPUT the same way, keeping the days to correct', async () => {
    // E.g. the start day was changed elsewhere meanwhile: the backend checks the saved one.
    await open(scheduleUrl, ...taskResponses(), {
      body: gqlError('BAD_USER_INPUT', 'The due date cannot be before the start date.'),
    });
    await screen.findByTestId('schedule-due-date');
    await pick('schedule-due-date', new Date(2026, 11, 9));
    await fireEvent.press(screen.getByTestId('schedule-save'));

    expect(await screen.findByTestId('schedule-due-error')).toHaveTextContent(DUE_BEFORE_START);
    expect(screen.getByTestId('schedule-due-date')).toHaveTextContent('9 Dec 2026');
    expect(screen.queryByText(SCHEDULE_SAVED)).not.toBeOnTheScreen();
  });
});

describe('Task schedule: clearing days', () => {
  it('clears the start day and keeps the due day, sending null for the start day only', async () => {
    const { fetchMock } = await open(scheduleUrl, ...taskResponses(), updated(savedTask({ startDate: null })));
    await screen.findByTestId('schedule-start-date');

    await clear('schedule-start-date');
    expect(screen.getByTestId('schedule-start-date')).toHaveTextContent('Not set');
    expect(screen.getByText(DATES_WILL_BE_REMOVED)).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('schedule-save'));

    expect(await screen.findByText(SCHEDULE_SAVED)).toBeOnTheScreen();
    expect(updateCalls(fetchMock)[0].variables.input).toEqual({ taskId: TASK_ID, startDate: null });
    expect(screen.getByTestId('schedule-due-date')).toHaveTextContent('11 Dec 2026');
  });

  it('clears the due day and keeps the start day', async () => {
    const { fetchMock } = await open(scheduleUrl, ...taskResponses(), updated(savedTask({ dueDate: null })));
    await screen.findByTestId('schedule-due-date');

    await clear('schedule-due-date');
    await fireEvent.press(screen.getByTestId('schedule-save'));

    await screen.findByText(SCHEDULE_SAVED);
    expect(updateCalls(fetchMock)[0].variables.input).toEqual({ taskId: TASK_ID, dueDate: null });
    expect(screen.getByTestId('schedule-start-date')).toHaveTextContent('7 Dec 2026');
  });

  it('Clear dates clears both; saved, the task is undated', async () => {
    const { fetchMock } = await open(scheduleUrl, ...taskResponses(), updated(savedTask({ startDate: null, dueDate: null })));
    await screen.findByTestId('schedule-clear');

    await fireEvent.press(screen.getByTestId('schedule-clear'));
    expect(screen.getByText(DATES_WILL_BE_REMOVED)).toBeOnTheScreen();
    expect(screen.queryByTestId('schedule-clear')).not.toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('schedule-save'));

    expect(await screen.findByText(DATES_CLEARED)).toBeOnTheScreen();
    expect(updateCalls(fetchMock)[0].variables.input).toEqual({ taskId: TASK_ID, startDate: null, dueDate: null });
    expect(screen.getByTestId('schedule-start-date')).toHaveTextContent('Not set');
    expect(screen.getByTestId('schedule-due-date')).toHaveTextContent('Not set');
  });
});

describe('Task schedule: a save that fails', () => {
  it('a server error that leaves the task unchanged: the design’s message, the draft kept, and Save again works', async () => {
    const { fetchMock } = await open(
      scheduleUrl,
      ...taskResponses(),
      { status: 500, body: { errors: [{ message: 'Unexpected Execution Error' }] } },
      // The outcome was unknown, so the task is read: still the old days, so it didn't save.
      ...taskResponses(),
      updated(savedTask({ dueDate: '2026-12-14T00:00:00Z' })),
    );
    await screen.findByTestId('schedule-due-date');
    await pick('schedule-due-date', new Date(2026, 11, 14));
    await fireEvent.press(screen.getByTestId('schedule-save'));

    expect(await screen.findByTestId('form-error')).toHaveTextContent(SCHEDULE_SAVE_FAILED);
    expect(screen.queryByText(SCHEDULE_SAVED)).not.toBeOnTheScreen();
    expect(screen.getByTestId('schedule-due-date')).toHaveTextContent('14 Dec 2026');

    await fireEvent.press(screen.getByTestId('schedule-save'));
    expect(await screen.findByText(SCHEDULE_SAVED)).toBeOnTheScreen();
    expect(updateCalls(fetchMock)).toHaveLength(2);
  });

  it('a lost connection after the backend did save: the read-back confirms it, without sending it again', async () => {
    const { fetchMock } = await open(
      scheduleUrl,
      ...taskResponses(),
      'network-error',
      ...taskResponses(savedTask({ dueDate: '2026-12-14T00:00:00Z' })),
    );
    await screen.findByTestId('schedule-due-date');
    await pick('schedule-due-date', new Date(2026, 11, 14));
    await fireEvent.press(screen.getByTestId('schedule-save'));

    expect(await screen.findByText(SCHEDULE_SAVED)).toBeOnTheScreen();
    expect(updateCalls(fetchMock)).toHaveLength(1);
  });

  it('a lost connection that can’t be checked either keeps the draft and says it couldn’t save', async () => {
    await open(scheduleUrl, ...taskResponses(), 'network-error', 'network-error');
    await screen.findByTestId('schedule-due-date');
    await pick('schedule-due-date', new Date(2026, 11, 14));
    await fireEvent.press(screen.getByTestId('schedule-save'));

    expect(await screen.findByTestId('form-error')).toHaveTextContent(SCHEDULE_SAVE_FAILED);
    expect(screen.getByTestId('schedule-due-date')).toHaveTextContent('14 Dec 2026');
    expect(screen.getByTestId('schedule-save')).toBeEnabled();
  });

  it('a role refused by the backend (AUTH_NOT_AUTHORIZED) reads the task again and shows the Reader view', async () => {
    await open(
      scheduleUrl,
      ...taskResponses(),
      { body: gqlError('AUTH_NOT_AUTHORIZED', 'Only an Owner or a Writer can change this task.') },
      ...taskResponses(savedTask(), 'READER'),
    );
    await screen.findByTestId('schedule-due-date');
    await pick('schedule-due-date', new Date(2026, 11, 14));
    await fireEvent.press(screen.getByTestId('schedule-save'));

    expect(await screen.findByText(SCHEDULE_READER_VIEW)).toBeOnTheScreen();
    expect(screen.getByTestId('schedule-due-date')).toHaveTextContent('11 Dec 2026');
    expect(screen.queryByTestId('schedule-save')).not.toBeOnTheScreen();
  });

  it('a task gone or a membership lost (NOT_FOUND) goes through the shared access check', async () => {
    await open(
      scheduleUrl,
      ...taskResponses(),
      { body: gqlError('NOT_FOUND', `Task '${TASK_ID}' was not found.`) },
      boardResponse([]),
      projectsResponse([project('WRITER')]),
    );
    await screen.findByTestId('schedule-due-date');
    await pick('schedule-due-date', new Date(2026, 11, 14));
    await fireEvent.press(screen.getByTestId('schedule-save'));

    expect(await screen.findByTestId('access-unavailable')).toBeOnTheScreen();
    expect(screen.queryByText(SCHEDULE_SAVED)).not.toBeOnTheScreen();
  });
});

describe('Task schedule: Cancel', () => {
  it('without changes, returns to the task at once', async () => {
    const { router } = await openFromDetails();
    await fireEvent.press(screen.getByTestId('schedule-cancel'));
    await waitFor(() => expect(router).toHavePathname(`/tasks/${TASK_ID}`));
  });

  it('with changes, asks first: Keep editing keeps the draft; Discard changes returns with nothing saved', async () => {
    const { router, fetchMock } = await openFromDetails('WRITER', savedTask(), ...taskResponses());
    await pick('schedule-due-date', new Date(2026, 11, 14));

    await fireEvent.press(screen.getByTestId('schedule-cancel'));
    expect(screen.getByText(DISCARD_SCHEDULE)).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('keep-editing'));
    expect(screen.getByTestId('schedule-due-date')).toHaveTextContent('14 Dec 2026');

    await fireEvent.press(screen.getByTestId('schedule-cancel'));
    await fireEvent.press(screen.getByTestId('discard-changes'));

    await waitFor(() => expect(router).toHavePathname(`/tasks/${TASK_ID}`));
    expect(await screen.findByTestId('task-due-date')).toHaveTextContent('Due date: Dec 11, 2026');
    expect(updateCalls(fetchMock)).toHaveLength(0);
  });

  it('Android’s back button asks too, instead of dropping the draft', async () => {
    const listeners: (() => boolean)[] = [];
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_, listener) => {
      listeners.push(listener as () => boolean);
      return { remove: () => undefined } as ReturnType<typeof BackHandler.addEventListener>;
    });
    await open(scheduleUrl, ...taskResponses());
    await screen.findByTestId('schedule-due-date');
    await pick('schedule-due-date', new Date(2026, 11, 14));

    let handled = false;
    await act(async () => {
      handled = listeners.at(-1)!();
    });

    expect(handled).toBe(true);
    expect(screen.getByText(DISCARD_SCHEDULE)).toBeOnTheScreen();
  });
});

describe('Task schedule: a Reader', () => {
  it('sees the saved days without any way to change them, and nothing is sent', async () => {
    const { fetchMock } = await openFromDetails('READER');

    expect(screen.getByText(SCHEDULE_READER_VIEW)).toBeOnTheScreen();
    expect(screen.getByTestId('schedule-start-date')).toHaveTextContent('7 Dec 2026');
    expect(screen.getByTestId('schedule-due-date')).toHaveTextContent('11 Dec 2026');
    // No picker trigger, Save, Clear or hint.
    expect(screen.queryByRole('button', { name: /Planned start date|Due date/ })).not.toBeOnTheScreen();
    expect(screen.queryByTestId('schedule-save')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('schedule-clear')).not.toBeOnTheScreen();
    expect(screen.queryByText(SCHEDULE_HINT)).not.toBeOnTheScreen();
    expect(screen.getByTestId('back-to-task')).toBeOnTheScreen();
    expect(updateCalls(fetchMock)).toHaveLength(0);
  });
});

describe('Task schedule: saved days everywhere', () => {
  it('Back to task shows the saved days on Task details, read again from the backend', async () => {
    const moved = savedTask({ startDate: '2026-12-08T00:00:00Z', dueDate: '2026-12-14T00:00:00Z' });
    const { router } = await openFromDetails('WRITER', savedTask(), updated(moved), ...taskResponses(moved));
    await pick('schedule-start-date', new Date(2026, 11, 8));
    await pick('schedule-due-date', new Date(2026, 11, 14));
    await fireEvent.press(screen.getByTestId('schedule-save'));
    await screen.findByText(SCHEDULE_SAVED);

    await fireEvent.press(screen.getByTestId('back-to-task'));

    await waitFor(() => expect(router).toHavePathname(`/tasks/${TASK_ID}`));
    expect(await screen.findByTestId('task-start-date')).toHaveTextContent('Start date: Dec 8, 2026');
    expect(screen.getByTestId('task-due-date')).toHaveTextContent('Due date: Dec 14, 2026');
  });

  it('cleared days show as Not set on Task details', async () => {
    const cleared = savedTask({ startDate: null, dueDate: null });
    await openFromDetails('WRITER', savedTask(), updated(cleared), ...taskResponses(cleared));
    await fireEvent.press(screen.getByTestId('schedule-clear'));
    await fireEvent.press(screen.getByTestId('schedule-save'));
    await screen.findByText(DATES_CLEARED);

    await fireEvent.press(screen.getByTestId('back-to-task'));

    expect(await screen.findByTestId('task-start-date')).toHaveTextContent('Start date: Not set');
    expect(screen.getByTestId('task-due-date')).toHaveTextContent('Due date: Not set');
  });
});

describe('Calendar days, never moved by a time zone', () => {
  it('reads the day from the API value itself, whatever the time or offset', () => {
    expect(scheduleFromTask({ startDate: '2026-12-07T00:00:00Z', dueDate: '2026-12-11T00:00:00.000Z' })).toEqual({
      startDate: '2026-12-07',
      dueDate: '2026-12-11',
    });
    // Built from the key, not a Date: the same in every time zone.
    expect(formatScheduleDate('2026-12-07')).toBe('7 Dec 2026');
    expect(formatScheduleDate('2026-01-01')).toBe('1 Jan 2026');
    expect(formatScheduleDate(null)).toBe('Not set');
  });

  it('keeps the day picked, at any local time of that day, and sends it as midnight UTC', () => {
    // A picker gives the chosen day in local time; early morning or late evening, it's that day.
    expect(toDateKey(new Date(2026, 11, 7, 0, 0))).toBe('2026-12-07');
    expect(toDateKey(new Date(2026, 11, 7, 23, 59))).toBe('2026-12-07');
    expect(scheduleChanges({ startDate: null, dueDate: null }, { startDate: '2026-12-07', dueDate: '2026-12-31' })).toEqual({
      startDate: '2026-12-07T00:00:00Z',
      dueDate: '2026-12-31T00:00:00Z',
    });
  });

  it('sends nothing for an unchanged day, null for a cleared one', () => {
    const saved = { startDate: '2026-12-07', dueDate: '2026-12-11' };
    expect(scheduleChanges(saved, saved)).toEqual({});
    expect(scheduleChanges(saved, { startDate: null, dueDate: '2026-12-11' })).toEqual({ startDate: null });
  });

  it('allows any combination of set and missing days, and the same day', () => {
    expect(validateSchedule({ startDate: null, dueDate: null })).toEqual({});
    expect(validateSchedule({ startDate: '2026-12-07', dueDate: null })).toEqual({});
    expect(validateSchedule({ startDate: null, dueDate: '2026-12-07' })).toEqual({});
    expect(validateSchedule({ startDate: '2026-12-07', dueDate: '2026-12-07' })).toEqual({});
    expect(validateSchedule({ startDate: '2026-12-07', dueDate: '2026-12-06' })).toEqual({ dueDate: DUE_BEFORE_START });
  });
});
