import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library';
import { AppState } from 'react-native';

import { ADD_TASK_COMMENT_MUTATION, TASK_COMMENTS_QUERY } from '../src/api/taskComments';
import { ARCHIVED_PROJECTS_QUERY, BOARD_WITH_TASKS_QUERY, PROJECTS_QUERY } from '../src/api/boards';
import { setSession } from '../src/auth/session';
import { commentValidationError, normalizeCommentDraft } from '../src/domain/taskComments';
import { API_URL, BOARD_ID, PROJECT_ID, PROJECTS, boardResponse, gqlError, taskNode } from '../test-utils/fakeBackend';
import { meResponse, renderApp, storedSession } from '../test-utils/renderApp';
import { resetSecureStore } from '../test-utils/secureStoreMock';

jest.mock('expo-secure-store', () => require('../test-utils/secureStoreMock'));

const TASK_ID = taskNode().id;
const CHILD_ID = '01a18766-8315-7c9c-90fd-5657de973499';
const timestamp = '2026-12-06T10:15:00.000Z';
const appStateListeners = new Set<(state: string) => void>();

type ReplyMode = 'success' | 'network' | 'unauthorized' | 'archived';

function makeComment(index: number) {
  return {
    id: `comment-${index}`,
    taskId: TASK_ID,
    body: `Comment ${index}`,
    createdAt: new Date(Date.UTC(2026, 11, 6, 10, index)).toISOString(),
    author: { id: `author-${index}`, email: `member${index}@example.com` },
  };
}

function mockBackend({
  role = 'OWNER',
  initialComments = [],
  archived = false,
}: { role?: string; initialComments?: ReturnType<typeof makeComment>[]; archived?: boolean } = {}) {
  const comments = [...initialComments];
  let nextReply: ReplyMode = 'success';
  let currentRole = role;
  let currentArchived = archived;
  let commentsUnavailable = false;
  let accessLost = false;
  const fetchMock = jest.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as { query: string; variables?: Record<string, unknown> };
    const respond = (payload: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(payload) });
    if (body.query === PROJECTS_QUERY) {
      const projects = PROJECTS.filter((project) => !currentArchived || project.id !== PROJECT_ID).map((project) => ({
        ...project,
        role: project.id === PROJECT_ID ? currentRole : 'WRITER',
        isArchived: false,
      }));
      return respond({ data: { projects } });
    }
    if (body.query === ARCHIVED_PROJECTS_QUERY) {
      const projects = currentArchived
        ? PROJECTS.filter((project) => project.id === PROJECT_ID).map((project) => ({
            ...project,
            role: currentRole,
            isArchived: true,
          }))
        : [];
      return respond({ data: { projects } });
    }
    if (body.query === BOARD_WITH_TASKS_QUERY) {
      if (accessLost) return respond(gqlError('NOT_FOUND', `Board '${BOARD_ID}' was not found.`));
      const parent = taskNode({ id: TASK_ID, readableId: 'TES-1', title: 'Existing task', parentTaskId: null });
      const child = taskNode({ id: CHILD_ID, readableId: 'TES-2', title: 'Child task', parentTaskId: TASK_ID });
      return respond(boardResponse([parent, child]).body);
    }
    if (body.query === TASK_COMMENTS_QUERY) {
      if (commentsUnavailable) return respond(gqlError('NOT_FOUND', `Task '${TASK_ID}' was not found.`));
      const page = Number(body.variables?.page ?? 1);
      const pageSize = Number(body.variables?.pageSize ?? 20);
      const totalPages = Math.ceil(comments.length / pageSize);
      return respond({
        data: {
          taskComments: {
            items: comments.slice((page - 1) * pageSize, page * pageSize),
            totalCount: comments.length,
            page,
            pageSize,
            totalPages,
            hasPreviousPage: page > 1 && totalPages > 0,
            hasNextPage: page < totalPages,
          },
        },
      });
    }
    if (body.query === ADD_TASK_COMMENT_MUTATION) {
      if (nextReply === 'network') {
        nextReply = 'success';
        throw new TypeError('Network request failed');
      }
      if (nextReply === 'unauthorized') {
        nextReply = 'success';
        return respond(gqlError('AUTH_NOT_AUTHORIZED', 'Only writers and owners can comment.'));
      }
      if (nextReply === 'archived') {
        nextReply = 'success';
        return respond(gqlError('PROJECT_ARCHIVED', 'The project is archived.'));
      }
      const input = body.variables?.input as { taskId: string; body: string };
      const saved = {
        id: 'comment-saved',
        taskId: input.taskId,
        body: input.body,
        createdAt: timestamp,
        author: { id: 'author-saved', email: 'writer@example.com' },
      };
      comments.push(saved);
      return respond({ data: { addTaskComment: saved } });
    }
    if (body.query.includes('query Me') || body.query.includes('me {')) return respond(meResponse().body);
    return respond({ data: null, errors: [{ message: 'Unexpected request in task comments test.' }] });
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return {
    fetchMock,
    comments,
    setNextReply: (reply: ReplyMode) => { nextReply = reply; },
    setRole: (nextRole: string) => { currentRole = nextRole; },
    setArchived: (value: boolean) => { currentArchived = value; },
    setCommentsUnavailable: (value: boolean) => { commentsUnavailable = value; },
    setAccessLost: (value: boolean) => { accessLost = value; },
  };
}

async function openComments(taskId = TASK_ID, server = mockBackend()) {
  resetSecureStore(storedSession());
  const router = await renderApp(`/tasks/${taskId}/comments?boardId=${BOARD_ID}`);
  return { router, ...server };
}

function requestsFor(fetchMock: jest.Mock, query: string) {
  return fetchMock.mock.calls
    .map(([, init]) => JSON.parse((init as RequestInit).body as string) as { query: string; variables?: Record<string, unknown> })
    .filter((request) => request.query === query);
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

describe('task comments screen', () => {
  it('opens at the newest page, preserves oldest-first order, and pages back', async () => {
    const initialComments = Array.from({ length: 22 }, (_, index) => makeComment(index + 1));
    const server = mockBackend({ initialComments });
    await openComments(TASK_ID, server);

    expect(await screen.findByText('Comment 21')).toBeTruthy();
    expect(screen.getByText('Comment 22')).toBeTruthy();
    expect(screen.getByText('member21@example.com', { exact: false })).toBeTruthy();
    expect(screen.getByText('Page 2 of 2 · 21–22 of 22 comments')).toBeTruthy();
    expect(requestsFor(server.fetchMock, TASK_COMMENTS_QUERY).map((request) => request.variables?.page)).toEqual([1, 2]);
    expect(requestsFor(server.fetchMock, TASK_COMMENTS_QUERY).every((request) => request.variables?.taskId === TASK_ID)).toBe(true);

    await fireEvent.press(screen.getByTestId('comments-previous'));
    expect(await screen.findByText('Comment 1')).toBeTruthy();
    expect(screen.queryByText('Comment 21')).toBeNull();
  });

  it('refreshes the last page when the app returns to the foreground', async () => {
    const server = mockBackend({ initialComments: [makeComment(1)] });
    await openComments(TASK_ID, server);
    expect(await screen.findByText('Comment 1')).toBeTruthy();
    server.comments.push(makeComment(2));

    await act(async () => {
      appStateListeners.forEach((listener) => listener('background'));
      appStateListeners.forEach((listener) => listener('active'));
    });

    expect(await screen.findByText('Comment 2')).toBeTruthy();
  });

  it('reads and posts a subtask discussion using the subtask ID, trimmed body, server author, and timestamp', async () => {
    const server = mockBackend();
    await openComments(CHILD_ID, server);
    expect(await screen.findByText('No comments yet. Start the discussion.')).toBeTruthy();
    expect(requestsFor(server.fetchMock, TASK_COMMENTS_QUERY)[0].variables?.taskId).toBe(CHILD_ID);

    await fireEvent.changeText(screen.getByTestId('comment-input'), '  First line\nSecond line  ');
    await fireEvent.press(screen.getByTestId('send-comment'));

    expect(await screen.findByText('First line\nSecond line')).toBeTruthy();
    expect(screen.getByText('writer@example.com', { exact: false })).toBeTruthy();
    expect(screen.getByText(/Dec 6|6 Dec/)).toBeTruthy();
    expect(screen.getByTestId('comment-input').props.value).toBe('');
    const mutation = requestsFor(server.fetchMock, ADD_TASK_COMMENT_MUTATION)[0];
    expect(mutation.variables).toEqual({ input: { taskId: CHILD_ID, body: 'First line\nSecond line' } });
  });

  it('shows an empty discussion and lets a Reader read without a composer', async () => {
    await openComments(TASK_ID, mockBackend({ role: 'READER', initialComments: [makeComment(1)] }));
    expect(await screen.findByText('Comment 1')).toBeTruthy();
    expect(screen.getByText(/Reader view/)).toBeTruthy();
    expect(screen.queryByTestId('comment-input')).toBeNull();
    expect(screen.queryByTestId('send-comment')).toBeNull();
  });

  it('keeps the draft when the backend refuses a Writer whose role changed to Reader', async () => {
    const server = mockBackend();
    await openComments(TASK_ID, server);
    await screen.findByText('No comments yet. Start the discussion.');
    await fireEvent.changeText(screen.getByTestId('comment-input'), 'Keep my draft');
    server.setRole('READER');
    server.setNextReply('unauthorized');
    await fireEvent.press(screen.getByTestId('send-comment'));

    expect(await screen.findByText('Only Writers and Owners can post comments.')).toBeTruthy();
    expect(screen.getByText(/Reader view/)).toBeTruthy();
    expect(screen.getByTestId('comment-input').props.value).toBe('Keep my draft');
    expect(screen.getByTestId('comment-input').props.editable).toBe(false);
    expect(screen.queryByTestId('send-comment')).toBeNull();
  });

  it('keeps comments readable and the draft visible when the project becomes archived during posting', async () => {
    const server = mockBackend();
    await openComments(TASK_ID, server);
    await screen.findByText('No comments yet. Start the discussion.');
    await fireEvent.changeText(screen.getByTestId('comment-input'), 'Saved nowhere yet');
    server.setArchived(true);
    server.setNextReply('archived');
    await fireEvent.press(screen.getByTestId('send-comment'));

    expect(await screen.findByText(/Archived project/)).toBeTruthy();
    expect(screen.getByText('This project is archived. Comments are read only.')).toBeTruthy();
    expect(screen.getByTestId('comment-input').props.value).toBe('Saved nowhere yet');
    expect(screen.getByTestId('comment-input').props.editable).toBe(false);
    expect(screen.queryByTestId('send-comment')).toBeNull();
  });

  it('clears a previously loaded thread when the comments query reports NOT_FOUND', async () => {
    const server = mockBackend({ initialComments: [makeComment(1)] });
    await openComments(TASK_ID, server);
    expect(await screen.findByText('Comment 1')).toBeTruthy();
    server.setCommentsUnavailable(true);
    server.setAccessLost(true);
    const scroll = screen.getByTestId('task-comments-screen-scroll');
    await act(async () => scroll.props.refreshControl.props.onRefresh());
    await waitFor(() => expect(screen.queryByText('Comment 1')).toBeNull());
    expect(screen.getByTestId('access-revoked')).toBeTruthy();
  });

  it('keeps the draft after an uncertain network result and requires a refresh before retry', async () => {
    const server = mockBackend();
    server.setNextReply('network');
    await openComments(TASK_ID, server);
    await screen.findByText('No comments yet. Start the discussion.');
    await fireEvent.changeText(screen.getByTestId('comment-input'), 'Keep this draft');
    await fireEvent.press(screen.getByTestId('send-comment'));

    expect(await screen.findByText(/Sending could not be confirmed/)).toBeTruthy();
    expect(screen.getByTestId('comment-input').props.value).toBe('Keep this draft');
    expect(screen.queryByTestId('send-comment')).toBeNull();
    await fireEvent.press(screen.getByTestId('comments-refresh-before-retry'));
    expect(await screen.findByTestId('send-comment')).toBeTruthy();
    expect(screen.getByTestId('comment-input').props.value).toBe('Keep this draft');
  });

  it('shows validation for a whitespace-only draft and does not send it', async () => {
    const server = mockBackend();
    await openComments(TASK_ID, server);
    await screen.findByText('No comments yet. Start the discussion.');
    await fireEvent.changeText(screen.getByTestId('comment-input'), '  \n  ');
    await fireEvent(screen.getByTestId('comment-input'), 'blur');

    expect(await screen.findByText('Add a comment, not only spaces.')).toBeTruthy();
    expect(screen.getByTestId('send-comment')).toBeDisabled();
    expect(requestsFor(server.fetchMock, ADD_TASK_COMMENT_MUTATION)).toHaveLength(0);
  });
});

describe('comment text validation', () => {
  it('trims surrounding whitespace, preserves internal newlines, and enforces the post-trim limit', () => {
    expect(normalizeCommentDraft('  one\n two  ')).toBe('one\n two');
    expect(commentValidationError(' \n  ')).toBe('Add a comment, not only spaces.');
    expect(commentValidationError(` ${'x'.repeat(10_000)} `)).toBeNull();
    expect(commentValidationError('x'.repeat(10_001))).toBe('Comments can be up to 10,000 characters.');
  });
});
