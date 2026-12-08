/**
 * US-14 against the real backend: editing a subtask with `updateTask` and deleting it with
 * `deleteSubtask`, through the app's own repository (the code the screens use).
 *
 * Run with the existing integration setup:
 *   LIVE_API_URL=http://localhost:8080 LIVE_EMAIL=… LIVE_PASSWORD=… npm run test:integration
 * Optional: LIVE_READER_EMAIL / LIVE_READER_PASSWORD, another existing account, for the Reader checks.
 *
 * Each run creates its own project (the backend has no project deletion) and archives it at the
 * end, so it never changes anyone else's data.
 */
import { loginRequest } from '../src/api/auth';
import { GraphQLResponseError, graphqlRequest, hasErrorCode } from '../src/api/graphql';
import { TASKS_WHERE_QUERY, UPDATE_TASK_MUTATION } from '../src/api/tasks';
import { getSession, setSession, type Session } from '../src/auth/session';
import { createBackendBoardRepository } from '../src/data/backendBoardRepository';
import { toEditTaskErrors } from '../src/domain/editTask';
import type { Task } from '../src/domain/models';
import { toDeleteSubtaskFailure } from '../src/domain/subtask';

const liveUrl = process.env.LIVE_API_URL;
const liveEmail = process.env.LIVE_EMAIL;
const livePassword = process.env.LIVE_PASSWORD;
const readerEmail = process.env.LIVE_READER_EMAIL;
const readerPassword = process.env.LIVE_READER_PASSWORD;

if (!liveUrl || !liveEmail || !livePassword) {
  throw new Error('Set LIVE_API_URL, LIVE_EMAIL and LIVE_PASSWORD to run the integration tests.');
}

const repository = createBackendBoardRepository();
const failureOf = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error('expected the request to fail');
    },
    (error: unknown) => error,
  );
const ids = (tasks: Task[]) => tasks.map((t) => t.id).sort();

let owner: Session;
let projectId: string;
let boardA: string;
let boardB: string;
let parent: Task;
let review: Task;
let guide: Task;
/** On board B, under the parent on board A. */
let remote: Task;

const subtask = (boardId: string, title: string, parentTaskId: string) =>
  repository.createTask({ boardId, title, parentTaskId });

beforeAll(async () => {
  process.env.EXPO_PUBLIC_API_URL = liveUrl;
  owner = await loginRequest({ email: liveEmail, password: livePassword });
  setSession(owner);
  const stamp = Date.now();
  projectId = (await repository.createProject(`US-14 live ${stamp}`)).id;
  boardA = (await repository.createBoard(projectId, 'Board A')).id;
  boardB = (await repository.createBoard(projectId, 'Board B')).id;
  parent = await repository.createTask({ boardId: boardA, title: 'Prepare launch checklist' });
  review = await subtask(boardA, 'Review permissions', parent.id);
  guide = await subtask(boardA, 'Update guide', parent.id);
  remote = await subtask(boardB, 'Translate guide', parent.id);
});

afterAll(async () => {
  if (projectId && owner) {
    setSession(owner);
    await graphqlRequest(`mutation { archiveProject(input: { projectId: "${projectId}" }) { id } }`).catch(() => undefined);
  }
  setSession(null);
});

describe('live: the parent and its subtasks', () => {
  it('reads every subtask of the parent, including the one on another board', async () => {
    const details = await repository.getTask(boardA, parent.id);
    expect(ids(details.subtasks)).toEqual(ids([review, guide, remote]));
    expect(details.subtasks.find((s) => s.id === remote.id)?.boardId).toBe(boardB);
  });

  it('finds the parent of a subtask that is on another board', async () => {
    const details = await repository.getTask(boardB, remote.id);
    expect(details.parent?.id).toBe(parent.id);
    expect(details.parent?.boardId).toBe(boardA);
  });
});

describe('live: editing a subtask with updateTask', () => {
  it('saves the title and description and keeps the same parent', async () => {
    const saved = await repository.updateTask(review.id, {
      title: '  Check release permissions  ',
      description: 'Confirm access before the release.',
      priority: 'HIGH',
    });
    expect(saved).toMatchObject({
      id: review.id,
      title: 'Check release permissions',
      description: 'Confirm access before the release.',
      priority: 'HIGH',
      parentTaskId: parent.id,
      boardId: boardA,
    });

    const details = await repository.getTask(boardA, parent.id);
    expect(details.subtasks.find((s) => s.id === review.id)?.title).toBe('Check release permissions');
    expect(ids(details.subtasks)).toEqual(ids([review, guide, remote]));
  });

  it('a subtask on another board keeps its board and parent', async () => {
    const saved = await repository.updateTask(remote.id, { title: 'Translate the guide' });
    expect(saved).toMatchObject({ id: remote.id, boardId: boardB, parentTaskId: parent.id });
  });

  it('refuses a parentTaskId in the update: the schema has no such field, and nothing changes', async () => {
    const error = await failureOf(
      graphqlRequest(UPDATE_TASK_MUTATION, { input: { taskId: guide.id, title: 'Moved', parentTaskId: review.id } }),
    );
    expect(error).toBeInstanceOf(GraphQLResponseError);
    const details = await repository.getTask(boardA, guide.id);
    expect(details.task).toMatchObject({ title: 'Update guide', parentTaskId: parent.id });
  });

  it('shows the backend’s title rules at the title', async () => {
    expect(toEditTaskErrors(await failureOf(repository.updateTask(guide.id, { title: '   ' }))).title).toBeDefined();
    expect(toEditTaskErrors(await failureOf(repository.updateTask(guide.id, { title: 'x'.repeat(201) }))).title).toBeDefined();
  });
});

describe('live: deleting a subtask with deleteSubtask', () => {
  it('refuses a subtask that has subtasks of its own, naming them, and deletes nothing', async () => {
    const grandchild = await subtask(boardA, 'Verify release roles, (SSO)', guide.id);
    const failure = toDeleteSubtaskFailure(await failureOf(repository.deleteSubtask(guide.id)));
    expect(failure).toMatchObject({
      kind: 'hasChildren',
      children: [{ readableId: grandchild.readableId, title: 'Verify release roles, (SSO)' }],
    });
    expect(ids((await repository.getTask(boardA, guide.id)).subtasks)).toEqual([grandchild.id]);

    // Deleted first, the child no longer stops it.
    await repository.deleteSubtask(grandchild.id);
  });

  it('refuses a task that isn’t a subtask', async () => {
    const failure = toDeleteSubtaskFailure(await failureOf(repository.deleteSubtask(parent.id)));
    expect(failure.kind).toBe('refused');
    expect((await repository.getTask(boardA, parent.id)).task.id).toBe(parent.id);
  });

  it('deletes only the chosen subtask; the parent and its other subtasks stay, and its status is unchanged', async () => {
    const before = (await repository.getTask(boardA, parent.id)).task.status;
    const result = await repository.deleteSubtask(review.id);
    expect(result.deletedTaskId).toBe(review.id);
    expect(result.parentTask).toMatchObject({ id: parent.id, status: before });

    const details = await repository.getTask(boardA, parent.id);
    expect(ids(details.subtasks)).toEqual(ids([guide, remote]));
    expect(details.task.status).toBe(before);
  });

  it('a second delete answers NOT_FOUND, read as “check again”', async () => {
    const error = await failureOf(repository.deleteSubtask(review.id));
    expect(hasErrorCode(error, 'NOT_FOUND')).toBe(true);
    expect(toDeleteSubtaskFailure(error).kind).toBe('notFound');
  });

  it('the deleted subtask is gone from every tasks read', async () => {
    const data = await graphqlRequest<{ tasks: { id: string }[] }>(TASKS_WHERE_QUERY, {
      where: { parentTaskId: { eq: parent.id } },
    });
    expect(data.tasks.map((t) => t.id).sort()).toEqual(ids([guide, remote]));
  });

  it('a subtask on another board is deleted the same way', async () => {
    const result = await repository.deleteSubtask(remote.id);
    expect(result).toMatchObject({ deletedTaskId: remote.id, parentTask: { id: parent.id } });
    expect(ids((await repository.getTask(boardA, parent.id)).subtasks)).toEqual([guide.id]);
  });
});

describe('live: parent completion (US-15) after a delete', () => {
  it('refuses the parent while a subtask is open, and allows it once the open one is deleted', async () => {
    const done = (await repository.getTask(boardA, parent.id)).doneColumnId!;
    const refused = await failureOf(repository.completeTask(parent.id, done));
    expect((refused as { failure?: { kind: string } }).failure?.kind).toBe('incompleteSubtasks');

    await repository.deleteSubtask(guide.id);
    const details = await repository.getTask(boardA, parent.id);
    expect(details.subtasks).toEqual([]);
    // Deleting didn't complete it.
    expect(details.task.status).not.toBe('DONE');

    expect((await repository.completeTask(parent.id, done)).status).toBe('DONE');
  });
});

const describeReader = readerEmail && readerPassword ? describe : describe.skip;
describeReader('live: a Reader', () => {
  let child: Task;
  beforeAll(async () => {
    setSession(owner);
    child = await subtask(boardA, 'Reader can’t touch this', parent.id);
    await repository.addMember(projectId, readerEmail!, 'READER');
    setSession(await loginRequest({ email: readerEmail!, password: readerPassword! }));
  });
  afterAll(() => setSession(owner));

  it('is refused editing and deleting a subtask, which stays as it was', async () => {
    expect(getSession()?.user.email).toBe(readerEmail);
    const details = await repository.getTask(boardA, child.id);
    expect(details.canEdit).toBe(false);

    const edit = await failureOf(repository.updateTask(child.id, { title: 'Changed' }));
    expect(hasErrorCode(edit, 'AUTH_NOT_AUTHORIZED')).toBe(true);
    const remove = toDeleteSubtaskFailure(await failureOf(repository.deleteSubtask(child.id)));
    expect(remove.kind).toBe('refused');

    setSession(owner);
    expect((await repository.getTask(boardA, child.id)).task.title).toBe('Reader can’t touch this');
  });
});

describe('live: an archived project', () => {
  it('refuses editing and deleting with PROJECT_ARCHIVED, and changes nothing', async () => {
    setSession(owner);
    const child = await subtask(boardA, 'Before the archive', parent.id);
    await graphqlRequest(`mutation { archiveProject(input: { projectId: "${projectId}" }) { id } }`);

    const edit = await failureOf(repository.updateTask(child.id, { title: 'After' }));
    expect(hasErrorCode(edit, 'PROJECT_ARCHIVED')).toBe(true);
    expect(toEditTaskErrors(edit).form).toMatch(/archived/);
    const remove = toDeleteSubtaskFailure(await failureOf(repository.deleteSubtask(child.id)));
    expect(remove).toMatchObject({ kind: 'refused', message: expect.stringMatching(/archived/) });

    // Still readable by its board, unchanged.
    expect((await repository.getTask(boardA, child.id)).task.title).toBe('Before the archive');
  });
});
