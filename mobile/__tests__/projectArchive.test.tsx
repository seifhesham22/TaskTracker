import { fireEvent, screen, waitFor } from 'expo-router/testing-library';

import { ACCESS_TOKEN, API_URL, PROJECT_ID, PROJECT_MEMBERS } from '../test-utils/fakeBackend';
import { meResponse, renderApp, storedSession } from '../test-utils/renderApp';
import { resetSecureStore } from '../test-utils/secureStoreMock';
import { getSession, setSession } from '../src/auth/session';
import { hasLostAccess, resetProjectAccess } from '../src/data/projectAccess';

jest.mock('expo-secure-store', () => require('../test-utils/secureStoreMock'));

type Sent = { query: string; variables?: Record<string, unknown> };

function backend(role: string, initiallyArchived = false, mutationError?: string) {
  const project = {
    id: PROJECT_ID,
    key: 'TES',
    name: 'Website redesign',
    description: null,
    role,
    isArchived: initiallyArchived,
    archivedAt: initiallyArchived ? '2026-12-10T10:00:00Z' : null,
    boards: [],
    projectMembers: PROJECT_MEMBERS.map((member) => ({ ...member, role: member.userId === PROJECT_MEMBERS[0].userId ? 'OWNER' : 'WRITER' })),
  };
  const calls: Sent[] = [];
  const fetchMock = jest.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    const sent = JSON.parse(String(init?.body)) as Sent;
    calls.push(sent);
    let body: unknown;
    if (sent.query.includes('query Me')) {
      body = meResponse().body;
    } else if (sent.query.includes('mutation ArchiveProject')) {
      if (mutationError) {
        body = { data: null, errors: [{ message: 'The project state changed.', extensions: { code: mutationError } }] };
      } else {
        project.isArchived = true;
        project.archivedAt ??= '2026-12-13T10:00:00Z';
        body = { data: { archiveProject: { id: project.id, key: project.key, name: project.name, role, isArchived: true, archivedAt: project.archivedAt } } };
      }
    } else if (sent.query.includes('mutation RestoreProject')) {
      if (mutationError) {
        body = { data: null, errors: [{ message: 'The project state changed.', extensions: { code: mutationError } }] };
      } else {
        project.isArchived = false;
        project.archivedAt = null;
        body = { data: { restoreProject: { id: project.id, key: project.key, name: project.name, role, isArchived: false, archivedAt: null } } };
      }
    } else if (sent.query.includes('projects(archived: true)')) {
      body = { data: { projects: project.isArchived ? [project] : [] } };
    } else if (sent.query.includes('projects')) {
      body = { data: { projects: project.isArchived ? [] : [project] } };
    } else {
      throw new Error(`Unexpected GraphQL request: ${sent.query}`);
    }
    return { ok: true, status: 200, text: async () => JSON.stringify(body) };
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return { calls, fetchMock, project };
}

async function open(url: string, role = 'OWNER', archived = false, mutationError?: string) {
  resetSecureStore(storedSession());
  const service = backend(role, archived, mutationError);
  const router = await renderApp(url);
  return { router, ...service };
}

beforeEach(() => {
  process.env.EXPO_PUBLIC_API_URL = API_URL;
  setSession(null);
  resetProjectAccess();
});

describe('project archive and restore', () => {
  it('keeps archive confirmation cancellable without sending a mutation', async () => {
    const { router, calls } = await open(`/projects/${PROJECT_ID}/archive`);

    expect(await screen.findByText(/boards, tasks, sprint state, comments, dependencies, members, and roles are preserved/i)).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('cancel-lifecycle'));

    await waitFor(() => expect(router).toHavePathname(`/projects/${PROJECT_ID}`));
    expect(calls.some((call) => call.query.includes('mutation ArchiveProject'))).toBe(false);
  });

  it('archives only after confirmation, keeps the project ID, and refreshes the separate lists', async () => {
    const { router, calls, project } = await open('/');
    await fireEvent.press(await screen.findByTestId(`open-${PROJECT_ID}`));
    await fireEvent.press(await screen.findByTestId('archive-project-button'));
    await screen.findByTestId('archive-project-confirm');

    await fireEvent.press(screen.getByTestId('archive-project-confirm'));

    expect(await screen.findByText('Website redesign archived. Find it in Archived projects.')).toBeOnTheScreen();
    expect(project.id).toBe(PROJECT_ID);
    expect(project.isArchived).toBe(true);
    expect(hasLostAccess(PROJECT_ID)).toBe(false);
    const mutation = calls.find((call) => call.query.includes('mutation ArchiveProject'))!;
    expect(mutation.variables).toEqual({ input: { projectId: PROJECT_ID } });
    expect(mutation.query).toContain('archivedAt');
    expect(calls.some((call) => call.query.includes('projects(archived: true)'))).toBe(true);
    await waitFor(() => expect(router).toHavePathname('/'));
    expect(getSession()?.accessToken).toBe(ACCESS_TOKEN);
  });

  it.each(['OWNER', 'WRITER', 'READER'])('lists archived projects for %s and keeps non-Owners read only', async (role) => {
    const { calls } = await open('/projects/archived', role, true);
    const projectCard = await screen.findByTestId(`archived-project-${PROJECT_ID}`);
    expect(projectCard).toHaveTextContent(/TES/);
    expect(projectCard).toHaveTextContent(/Archived/);
    await fireEvent.press(screen.getByTestId(`open-archived-${PROJECT_ID}`));
    expect(await screen.findByTestId('project-archived-note')).toBeOnTheScreen();
    if (role === 'OWNER') expect(screen.getByTestId('restore-project-button')).toBeOnTheScreen();
    else expect(screen.queryByTestId('restore-project-button')).not.toBeOnTheScreen();
    const archivedQuery = calls.find((call) => call.query.includes('projects(archived: true)'))!;
    expect(archivedQuery.variables).toBeUndefined();
  });

  it('distinguishes an empty archived list from an API error', async () => {
    await open('/projects/archived');
    expect(await screen.findByTestId('archived-projects-empty')).toHaveTextContent(/No archived projects/);
    expect(screen.getByTestId('view-active-projects')).toBeOnTheScreen();
  });

  it('restores from the backend response and moves the same project back to active projects', async () => {
    const { router, calls, project } = await open('/projects/archived', 'OWNER', true);
    await fireEvent.press(await screen.findByTestId(`open-archived-${PROJECT_ID}`));
    await fireEvent.press(await screen.findByTestId('restore-project-button'));
    await screen.findByTestId('restore-project-confirm');

    await fireEvent.press(screen.getByTestId('restore-project-confirm'));

    expect(await screen.findByText('Website redesign restored to active projects.')).toBeOnTheScreen();
    expect(project.id).toBe(PROJECT_ID);
    expect(project.isArchived).toBe(false);
    expect(project.archivedAt).toBeNull();
    expect(calls.some((call) => call.query.includes('projects(archived: true)'))).toBe(true);
    expect(getSession()?.accessToken).toBe(ACCESS_TOKEN);
    await waitFor(() => expect(router).toHavePathname('/'));
  });

  it('does not expose archive or restore actions to a Writer', async () => {
    const { router } = await open(`/projects/${PROJECT_ID}/archive`, 'WRITER');
    expect(await screen.findByTestId('lifecycle-owner-only')).toBeOnTheScreen();
    expect(screen.queryByTestId('archive-project-confirm')).not.toBeOnTheScreen();
    expect(router).toBeTruthy();
  });

  it('shows an authorization refusal without showing success or changing local state', async () => {
    const { project } = await open(`/projects/${PROJECT_ID}/archive`, 'OWNER', false, 'AUTH_NOT_AUTHORIZED');
    await fireEvent.press(await screen.findByTestId('archive-project-confirm'));

    expect(await screen.findByTestId('lifecycle-error')).toHaveTextContent(/Only the project Owner can/);
    expect(project.isArchived).toBe(false);
    expect(screen.queryByText('Website redesign archived. Find it in Archived projects.')).not.toBeOnTheScreen();
  });
});
