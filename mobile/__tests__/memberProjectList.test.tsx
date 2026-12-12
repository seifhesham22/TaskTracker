import { router as appRouter } from 'expo-router';
import { act, fireEvent, screen, waitFor, within } from 'expo-router/testing-library';
import { AppState } from 'react-native';

import { PROJECTS_QUERY, type ProjectNode } from '../src/api/boards';
import { getSession, setSession } from '../src/auth/session';
import { hasLostAccess } from '../src/data/projectAccess';
import {
  LOADING_PROJECTS,
  NO_PROJECTS,
  PROJECTS_LOAD_NETWORK,
  PROJECTS_LOAD_SERVER,
  PROJECTS_REFRESH_FAILED,
} from '../src/domain/projectList';
import {
  ACCESS_TOKEN,
  API_URL,
  type FakeResponse,
  PROJECT_MEMBERS,
  mockFetch,
  projectsResponse,
} from '../test-utils/fakeBackend';
import { meResponse, renderApp, storedSession } from '../test-utils/renderApp';
import { resetSecureStore } from '../test-utils/secureStoreMock';

jest.mock('expo-secure-store', () => require('../test-utils/secureStoreMock'));

/**
 * US-6: the member project list. Every answer here is the backend's `projects`, which lists only
 * the signed-in user's projects (by name), each with their role.
 */

const LAUNCH = '01a18766-48a1-7b2e-9c3f-5d6e7f809a01';
const REDESIGN = '01a18766-48a1-7b2e-9c3f-5d6e7f809a02';
const ARCHIVE = '01a18766-48a1-7b2e-9c3f-5d6e7f809a03';
const SPRINT_4 = '01a18766-48b5-7fb8-a04c-13e1bf648d04';

const project = (id: string, name: string, role: string, overrides: Partial<ProjectNode> = {}): ProjectNode => ({
  id,
  name,
  role,
  boards: [],
  projectMembers: PROJECT_MEMBERS,
  ...overrides,
});
const launch = project(LAUNCH, 'Product launch', 'WRITER');
const redesign = project(REDESIGN, 'Website redesign', 'OWNER', {
  boards: [{ id: SPRINT_4, name: 'Sprint 4', columns: [{ id: 'c1' }] }],
});
const archive = project(ARCHIVE, 'Records', 'READER');

/** The `projects` query's answer: the user's own projects only, in the backend's order. */
const mine = (...projects: ProjectNode[]) => projectsResponse(projects);
const serverError: FakeResponse = { status: 500, body: { errors: [{ message: 'Unexpected Execution Error' }] } };

type Sent = { query: string; variables?: Record<string, unknown> };
const sent = (fetchMock: jest.Mock): Sent[] =>
  fetchMock.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string));
const projectsCalls = (fetchMock: jest.Mock) => sent(fetchMock).filter((b) => b.query === PROJECTS_QUERY);
const authorization = (fetchMock: jest.Mock, call: number) =>
  ((fetchMock.mock.calls[call][1] as RequestInit).headers as Headers).get('Authorization');

/** The app reopened with a stored session: `me` confirms it, then the list reads the projects. */
async function open(url: string, ...responses: FakeResponse[]) {
  resetSecureStore(storedSession());
  const fetchMock = mockFetch(meResponse(), ...responses);
  const router = await renderApp(url);
  return { router, fetchMock };
}

const cardNames = () =>
  screen.getAllByTestId(/^project-[0-9a-f-]{36}$/).map((card) => within(card).getByRole('header').props.children);

const pull = async (testID = 'projects-screen-scroll') => {
  const scroll = screen.getByTestId(testID);
  await act(async () => (scroll.props.refreshControl.props.onRefresh as () => void)());
};

// The app going to the background and coming back, as React Native reports it.
const appStateListeners = new Set<(state: string) => void>();
async function resume() {
  await act(async () => appStateListeners.forEach((listener) => listener('background')));
  await act(async () => appStateListeners.forEach((listener) => listener('active')));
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

describe('Your projects: the member-scoped list', () => {
  it('shows the user’s projects as in the design: name, role, Open project, Refresh and Create', async () => {
    await open('/', mine(launch, redesign));

    expect(await screen.findByText('Product launch')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Your projects' })).toBeOnTheScreen();
    expect(screen.getByText('Projects you belong to')).toBeOnTheScreen();
    const card = screen.getByTestId(`project-${LAUNCH}`);
    expect(within(card).getByText('Writer · Private project')).toBeOnTheScreen();
    expect(within(card).getByRole('button', { name: 'Open Product launch' })).toBeOnTheScreen();
    // One action per card, as in the design: the rest is in the workspace.
    expect(within(card).getAllByRole('button')).toHaveLength(1);
    expect(within(screen.getByTestId(`project-${REDESIGN}`)).getByText('Owner · Private project')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Refresh projects' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Create project' })).toBeOnTheScreen();
  });

  it('asks the backend’s `projects` with the session’s token and no userId', async () => {
    const { fetchMock } = await open('/', mine(launch));
    await screen.findByText('Product launch');

    const calls = projectsCalls(fetchMock);
    expect(calls).toHaveLength(1);
    expect(calls[0].variables).toBeUndefined();
    expect(calls[0].query).not.toMatch(/\$userId|projects\s*\(/);
    expect(authorization(fetchMock, 1)).toBe(`Bearer ${ACCESS_TOKEN}`);
  });

  it('shows exactly the projects the backend returned, in its order, with each role', async () => {
    // Not alphabetical on purpose: the app keeps the backend's order and adds nothing.
    await open('/', mine(redesign, archive, launch));
    await screen.findByText('Website redesign');

    expect(cardNames()).toEqual(['Website redesign', 'Records', 'Product launch']);
    expect(within(screen.getByTestId(`project-${ARCHIVE}`)).getByText('Reader · Private project')).toBeOnTheScreen();
  });

  it('shows nothing of any project while loading, then the answer', async () => {
    resetSecureStore(storedSession());
    let answer!: (value: unknown) => void;
    const ok = (body: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });
    const queue = [async () => ok(meResponse().body), () => new Promise((resolve) => (answer = resolve))];
    globalThis.fetch = jest.fn(() => queue.shift()!()) as unknown as typeof fetch;
    await renderApp('/');

    expect(await screen.findByLabelText(LOADING_PROJECTS)).toBeOnTheScreen();
    // Placeholder shapes only, hidden from screen readers: the note above is what they announce.
    expect(screen.getByTestId('projects-skeleton', { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.queryByText(NO_PROJECTS)).not.toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Create project' })).not.toBeOnTheScreen();

    await act(async () => answer(ok(mine(launch).body)));
    expect(await screen.findByText('Product launch')).toBeOnTheScreen();
    expect(screen.queryByTestId('projects-loading')).not.toBeOnTheScreen();
  });
});

describe('No project membership', () => {
  it('a successful empty answer shows the empty state and Create project, not an error', async () => {
    const { router } = await open('/', mine());

    expect(await screen.findByText(NO_PROJECTS)).toBeOnTheScreen();
    expect(screen.queryByTestId('projects-load-error')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('projects-refresh-error')).not.toBeOnTheScreen();
    expect(screen.queryByTestId(/^project-[0-9a-f-]{36}$/)).not.toBeOnTheScreen();
    // The session goes on.
    expect(getSession()?.accessToken).toBe(ACCESS_TOKEN);

    await fireEvent.press(screen.getByRole('button', { name: 'Create project' }));
    await waitFor(() => expect(router).toHavePathname('/projects/new'));
  });
});

describe('The list can’t be loaded', () => {
  it('a lost connection says so, and Try again repeats the query', async () => {
    const { fetchMock } = await open('/', 'network-error', mine(launch));

    expect(await screen.findByTestId('projects-load-error')).toHaveTextContent(PROJECTS_LOAD_NETWORK);
    expect(screen.queryByText(NO_PROJECTS)).not.toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('projects-retry'));

    expect(await screen.findByText('Product launch')).toBeOnTheScreen();
    expect(screen.queryByTestId('projects-load-error')).not.toBeOnTheScreen();
    expect(projectsCalls(fetchMock)).toHaveLength(2);
  });

  it('a server error is the server’s problem, not the connection’s', async () => {
    await open('/', serverError);
    expect(await screen.findByTestId('projects-load-error')).toHaveTextContent(PROJECTS_LOAD_SERVER);
  });

  it('a failed refresh keeps the last confirmed list with the design’s note, and Try again', async () => {
    await open('/', mine(launch, redesign), 'network-error', mine(launch, redesign));
    await screen.findByText('Product launch');

    await fireEvent.press(screen.getByRole('button', { name: 'Refresh projects' }));

    expect(await screen.findByTestId('projects-refresh-error')).toHaveTextContent(PROJECTS_REFRESH_FAILED);
    expect(cardNames()).toEqual(['Product launch', 'Website redesign']);
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByTestId('projects-refresh-error')).not.toBeOnTheScreen());
    expect(screen.getByRole('button', { name: 'Refresh projects' })).toBeOnTheScreen();
  });
});

describe('Opening a project’s workspace', () => {
  it('opens the existing workspace with the project’s id, its boards and backlog, and Back returns', async () => {
    const { router, fetchMock } = await open('/', mine(launch, redesign), mine(launch, redesign), mine(launch, redesign));
    await fireEvent.press(await screen.findByRole('button', { name: 'Open Website redesign' }));

    await waitFor(() => expect(router).toHavePathname(`/projects/${REDESIGN}`));
    expect(await screen.findByRole('header', { name: 'Website redesign' })).toBeOnTheScreen();
    expect(screen.getByTestId('project-subtitle')).toHaveTextContent('Workspace · Owner');
    expect(screen.getByText('Project opened')).toBeOnTheScreen();
    const board = screen.getByTestId(`board-${SPRINT_4}`);
    expect(within(board).getByText('Board · Website redesign')).toBeOnTheScreen();
    expect(within(board).getByRole('button', { name: 'Open board Sprint 4' })).toBeOnTheScreen();
    expect(within(screen.getByTestId('project-backlog')).getByText('Work not yet assigned to a sprint')).toBeOnTheScreen();
    // The workspace checked membership itself, with the same query.
    expect(projectsCalls(fetchMock)).toHaveLength(2);

    await fireEvent.press(screen.getByTestId('back-to-projects'));

    await waitFor(() => expect(router).toHavePathname('/'));
    // Back on the list, it is read again.
    await waitFor(() => expect(projectsCalls(fetchMock)).toHaveLength(3));
    expect(await screen.findByText('Product launch')).toBeOnTheScreen();
  });

  it('opens a project once, however often Open project is tapped', async () => {
    await open('/', mine(launch), mine(launch));
    const button = await screen.findByRole('button', { name: 'Open Product launch' });

    await fireEvent.press(button);
    await fireEvent.press(button);

    expect(await screen.findByText('Project opened')).toBeOnTheScreen();
    expect(screen.getAllByTestId('project-screen', { includeHiddenElements: true })).toHaveLength(1);
  });

  it('the backlog card opens the project’s backlog', async () => {
    const { router } = await open(`/projects/${REDESIGN}`, mine(redesign), mine(redesign), {
      body: { data: { backlog: { items: [], totalCount: 0, page: 1, pageSize: 20, totalPages: 0, hasNextPage: false } } },
    });
    await fireEvent.press(await screen.findByRole('button', { name: 'Open the backlog of Website redesign' }));
    await waitFor(() => expect(router).toHavePathname(`/projects/${REDESIGN}/backlog`));
  });
});

describe('Membership revoked', () => {
  it('a project the backend no longer returns leaves the list on refresh; the others stay, signed in', async () => {
    const { fetchMock } = await open('/', mine(launch, redesign), mine(launch), mine(launch), mine(launch));
    await screen.findByText('Website redesign');

    await pull();

    await waitFor(() => expect(screen.queryByText('Website redesign')).not.toBeOnTheScreen());
    expect(screen.getByText('Product launch')).toBeOnTheScreen();
    expect(hasLostAccess(REDESIGN)).toBe(true);
    expect(getSession()?.accessToken).toBe(ACCESS_TOKEN);
    expect(screen.getByRole('button', { name: 'Log out' })).toBeOnTheScreen();

    // The same token goes on opening the projects the user still has.
    await fireEvent.press(screen.getByRole('button', { name: 'Open Product launch' }));
    expect(await screen.findByRole('header', { name: 'Product launch' })).toBeOnTheScreen();
    const last = fetchMock.mock.calls.length - 1;
    expect(authorization(fetchMock, last)).toBe(`Bearer ${ACCESS_TOKEN}`);
  });

  it('opening a project the user was removed from: the backend’s NOT_FOUND shows Project unavailable, and the list drops it', async () => {
    // The list still shows it; by the time it is opened the backend no longer lists it.
    const { router } = await open('/', mine(launch, redesign), mine(launch), mine(launch), mine(launch));
    await fireEvent.press(await screen.findByRole('button', { name: 'Open Website redesign' }));

    expect(await screen.findByRole('header', { name: 'Project unavailable' })).toBeOnTheScreen();
    expect(screen.getByText('Your access may have changed.')).toBeOnTheScreen();
    expect(screen.getByText('Return to your projects. Contact an Owner if you need access.')).toBeOnTheScreen();
    expect(screen.queryByTestId(`board-${SPRINT_4}`)).not.toBeOnTheScreen();
    // The list under it, still in the stack, has already let it go.
    const hidden = { includeHiddenElements: true };
    expect(screen.queryByText('Website redesign', hidden)).not.toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('back-to-projects'));

    await waitFor(() => expect(router).toHavePathname('/'));
    expect(await screen.findByText('Product launch')).toBeOnTheScreen();
    expect(screen.queryByText('Website redesign')).not.toBeOnTheScreen();
    // Back to the list itself, not to the refused workspace.
    expect(appRouter.canGoBack()).toBe(false);
  });

  it('a project id kept from before is checked again, and refused the same way', async () => {
    await open('/', mine(launch), mine(launch), mine(launch));
    await screen.findByText('Product launch');

    await act(async () => appRouter.push(`/projects/${REDESIGN}`));

    expect(await screen.findByTestId('access-unavailable')).toBeOnTheScreen();
    expect(screen.queryByText('Website redesign')).not.toBeOnTheScreen();
  });

  it('a refresh that fails after a refusal never brings the refused project back', async () => {
    await open('/', mine(launch, redesign), mine(launch), mine(launch), 'network-error');
    await fireEvent.press(await screen.findByRole('button', { name: 'Open Website redesign' }));
    await screen.findByTestId('access-unavailable');

    await fireEvent.press(screen.getByTestId('back-to-projects'));

    expect(await screen.findByTestId('projects-refresh-error')).toHaveTextContent(PROJECTS_REFRESH_FAILED);
    expect(cardNames()).toEqual(['Product launch']);
  });
});

describe('Refreshing the list', () => {
  it('reads once when the list opens, not again until asked', async () => {
    const { fetchMock } = await open('/', mine(launch));
    await screen.findByText('Product launch');
    await act(async () => {
      for (let i = 0; i < 10; i++) await Promise.resolve();
    });
    expect(projectsCalls(fetchMock)).toHaveLength(1);
  });

  it('pull-to-refresh reads the projects again', async () => {
    const { fetchMock } = await open('/', mine(launch), mine(launch, redesign));
    await screen.findByText('Product launch');

    await pull();

    expect(await screen.findByText('Website redesign')).toBeOnTheScreen();
    expect(projectsCalls(fetchMock)).toHaveLength(2);
  });

  it('coming back to the foreground reads them again and drops a project the user lost', async () => {
    const { fetchMock } = await open('/', mine(launch, redesign), mine(redesign), mine());
    await screen.findByText('Product launch');

    await resume();

    await waitFor(() => expect(screen.queryByText('Product launch')).not.toBeOnTheScreen());
    expect(screen.getByText('Website redesign')).toBeOnTheScreen();
    expect(projectsCalls(fetchMock)).toHaveLength(2);
  });
});
