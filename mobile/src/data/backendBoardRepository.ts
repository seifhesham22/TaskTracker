import {
  archivedProjectsRequest,
  boardWithTasksRequest,
  projectsRequest,
  toBoardColumn,
  toBoardSummaries,
  toProjectMembers,
  toProjectSummary,
  toTask,
  type ProjectNode,
} from '../api/boards';
import { getSession } from '../auth/session';
import { ConfigurationError } from '../api/client';
import { GraphQLResponseError, NOT_AUTHENTICATED, NetworkError, hasErrorCode } from '../api/graphql';
import { backlogRequest, rankTaskRequest, type BacklogItemNode } from '../api/backlog';
import { MAX_PAGE_SIZE, addTaskDependencyRequest, searchTasksRequest } from '../api/dependencies';
import { EMPTY_QUERY, backlogVariables, type BacklogItem, type BacklogQuery } from '../domain/backlog';
import { addProjectMemberRequest, removeProjectMemberRequest } from '../api/members';
import { createBoardRequest } from '../api/createBoard';
import { setWorkloadThresholdRequest, workloadRequest } from '../api/workload';
import { scheduleRequest } from '../api/schedule';
import { forecastRequest } from '../api/forecast';
import { projectSummaryRequest } from '../api/projectSummary';
import { addTaskCommentRequest, taskCommentsRequest } from '../api/taskComments';
import { toProjectTimeline } from '../domain/timeline';
import { boardTasksRequest } from '../api/boardTasks';
import { toProjectWorkload } from '../domain/workload';
import { toProjectForecast } from '../domain/forecast';
import { toProjectProgressSummary } from '../domain/projectSummary';
import { archiveProjectRequest, createProjectRequest, restoreProjectRequest } from '../api/projects';
import {
  assignTaskRequest,
  createTaskRequest,
  deleteSubtaskRequest,
  tasksWhereRequest,
  moveTaskRequest,
  unassignTaskRequest,
  updateTaskRequest,
} from '../api/tasks';
import { looksLikeKey } from '../domain/dependencies';
import { SESSION_EXPIRED } from '../domain/authErrors';
import { CompleteTaskError, toCompleteTaskFailure } from '../domain/completeTask';
import { CreateTaskError, toCreateTaskFailure } from '../domain/createTaskErrors';
import type { BoardData, CreateTaskInput, TaskDetails, UpdateTaskChanges } from '../domain/models';
import { MEMBERS_LOAD_FAILED as PROJECT_MEMBERS_LOAD_FAILED, PROJECT_NOT_FOUND } from '../domain/members';
import { toMoveTaskError } from '../domain/moveTaskErrors';
import { BoardLoadError, type BoardRepository } from './BoardRepository';

export const NOT_SIGNED_IN = 'You’re not logged in. Log in to see your projects.';
export const USER_NOT_FOUND = 'Your account wasn’t found on the server. Log out and log in again.';
export const BOARD_LOAD_NETWORK = 'We couldn’t reach the server. Check your connection and try again.';
export const BOARD_LOAD_SERVER = 'Something went wrong on the server while loading the board.';

export const MEMBERS_NEED_SIGN_IN =
  'Project members can’t be listed because you’re not logged in. You can still create the task without an assignee.';
export const MEMBERS_NOT_IN_PROJECT =
  'You aren’t a member of this board’s project, so its members can’t be listed. You can still create the task without an assignee.';
export const MEMBERS_LOAD_FAILED =
  'Couldn’t load the project’s members. You can still create the task without an assignee.';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BOARD_NOT_FOUND = /^Board '([^']+)' was not found\.$/;
const USER_NOT_FOUND_MESSAGE = /^User '[^']+' was not found\.$/;

/**
 * The signed-in user, or null: used only to know someone is signed in. The backend takes the user
 * from the access token, so the id is never sent with `projects`.
 */
export function getSignedInUserId(): string | null {
  return getSession()?.user.id ?? null;
}

const notFoundMessage = (boardId: string) => `Board '${boardId}' was not found.`;

function hasError(error: unknown, code: string, message: RegExp): string | null {
  if (!(error instanceof GraphQLResponseError)) return null;
  const entry = error.errors.find((e) => e.extensions?.code === code && message.test(e.message ?? ''));
  return entry ? entry.message : null;
}

function missingBoardMessage(error: unknown, boardId: string): string | null {
  const message = hasError(error, 'NOT_FOUND', BOARD_NOT_FOUND);
  const missingId = message ? BOARD_NOT_FOUND.exec(message)?.[1] : undefined;
  return missingId?.toLowerCase() === boardId.toLowerCase() ? message : null;
}

function toBoardLoadError(error: unknown, boardId?: string): BoardLoadError {
  if (error instanceof ConfigurationError) return new BoardLoadError('configuration', error.message);
  const boardMissing = boardId ? missingBoardMessage(error, boardId) : null;
  if (boardMissing) return new BoardLoadError('notFound', boardMissing);
  if (hasError(error, 'NOT_FOUND', USER_NOT_FOUND_MESSAGE)) return new BoardLoadError('server', USER_NOT_FOUND);
  if (hasErrorCode(error, NOT_AUTHENTICATED)) return new BoardLoadError('expired', SESSION_EXPIRED);
  // The backend's code for a refusal by role or ownership: access is refused, like NOT_FOUND.
  if (hasErrorCode(error, 'AUTH_NOT_AUTHORIZED')) return new BoardLoadError('notFound', (error as Error).message);
  if (error instanceof NetworkError) return new BoardLoadError('network', BOARD_LOAD_NETWORK);
  return new BoardLoadError('server', BOARD_LOAD_SERVER);
}

type ProjectLookup = { project: ProjectNode } | { unavailable: string };

async function findProject(userId: string | null, projectId: string): Promise<ProjectLookup> {
  if (!userId) return { unavailable: MEMBERS_NEED_SIGN_IN };
  try {
    let project = (await projectsRequest()).find((p) => p.id === projectId);
    if (!project) project = (await archivedProjectsRequest()).find((p) => p.id === projectId);
    return project ? { project } : { unavailable: MEMBERS_NOT_IN_PROJECT };
  } catch {
    return { unavailable: MEMBERS_LOAD_FAILED };
  }
}

const toBacklogItem = (node: BacklogItemNode): BacklogItem => ({
  id: node.id,
  readableId: node.readableId,
  title: node.title,
  status: node.status,
  columnName: node.column.name,
  priority: node.priority,
  storyPoints: node.storyPoints,
  boardId: node.boardId,
});

export const TASK_NOT_FOUND = 'This task doesn’t exist any more, or was moved to another board.';

export function createBackendBoardRepository(): BoardRepository {
  const repository: BoardRepository = {
    async listProjects() {
      const userId = getSignedInUserId();
      if (!userId) throw new BoardLoadError('configuration', NOT_SIGNED_IN);
      try {
        return (await projectsRequest()).map(toProjectSummary);
      } catch (error) {
        throw toBoardLoadError(error);
      }
    },

    async listArchivedProjects() {
      const userId = getSignedInUserId();
      if (!userId) throw new BoardLoadError('configuration', NOT_SIGNED_IN);
      try {
        return (await archivedProjectsRequest()).map(toProjectSummary);
      } catch (error) {
        throw toBoardLoadError(error);
      }
    },

    async archiveProject(projectId) {
      return archiveProjectRequest(projectId);
    },

    async restoreProject(projectId) {
      return restoreProjectRequest(projectId);
    },

    async getProject(projectId: string, includeArchived = false) {
      const userId = getSignedInUserId();
      if (!userId) throw new BoardLoadError('configuration', NOT_SIGNED_IN);
      let project;
      try {
        project = (await projectsRequest()).find((p) => p.id === projectId);
        if (!project && includeArchived) project = (await archivedProjectsRequest()).find((p) => p.id === projectId);
      } catch (error) {
        throw toBoardLoadError(error);
      }
      // `projects` lists only the user's own, so a project missing from it is one they can't see.
      if (!project) throw new BoardLoadError('notFound', PROJECT_NOT_FOUND);
      return {
        id: project.id,
        key: project.key,
        name: project.name,
        role: project.role ?? null,
        isArchived: project.isArchived ?? false,
        archivedAt: project.archivedAt ?? null,
        boards: project.boards.map((b) => ({ id: b.id, name: b.name, columnCount: b.columns?.length ?? 0 })),
      };
    },

    async createBoard(projectId: string, name: string) {
      const board = await createBoardRequest(projectId, name);
      return { id: board.id, projectId: board.projectId, name: board.name };
    },

    async createProject(name: string) {
      return toProjectSummary(await createProjectRequest(name));
    },

    async getProjectMembers(projectId: string) {
      const userId = getSignedInUserId();
      if (!userId) throw new BoardLoadError('configuration', NOT_SIGNED_IN);
      let project;
      try {
        project = (await projectsRequest()).find((p) => p.id === projectId);
        if (!project) project = (await archivedProjectsRequest()).find((p) => p.id === projectId);
      } catch (error) {
        const failure = toBoardLoadError(error);
        throw failure.message === BOARD_LOAD_SERVER
          ? new BoardLoadError('server', PROJECT_MEMBERS_LOAD_FAILED)
          : failure;
      }
      // `projects` lists only the user's own, so a project that's missing is one they can't see.
      if (!project) throw new BoardLoadError('notFound', PROJECT_NOT_FOUND);
      return {
        projectId: project.id,
        projectName: project.name,
        role: project.role ?? null,
        isArchived: project.isArchived ?? false,
        members: project.projectMembers.map((m) => ({
          userId: m.userId,
          userName: m.userName,
          role: m.role ?? '',
        })),
      };
    },

    async addMember(projectId, email, role) {
      const member = await addProjectMemberRequest(projectId, email, role);
      return {
        userId: member.userId,
        userName: member.userName,
        role: member.role,
      };
    },

    async getKnownAccounts(projectId) {
      const userId = getSignedInUserId();
      if (!userId) throw new BoardLoadError('configuration', NOT_SIGNED_IN);
      const projects = await projectsRequest();
      const project = projects.find((p) => p.id === projectId);
      return {
        accounts: projects.flatMap((p) => p.projectMembers.map((m) => m.userName)),
        members: (project?.projectMembers ?? []).map((m) => ({
          userId: m.userId,
          userName: m.userName,
          role: m.role ?? '',
        })),
      };
    },

    async removeMember(projectId, userId) {
      await removeProjectMemberRequest(projectId, userId);
    },

    async listBoards() {
      const userId = getSignedInUserId();
      if (!userId) throw new BoardLoadError('configuration', NOT_SIGNED_IN);
      try {
        return toBoardSummaries(await projectsRequest());
      } catch (error) {
        throw toBoardLoadError(error);
      }
    },

    async getBoard(boardId: string): Promise<BoardData> {
      if (!UUID.test(boardId)) throw new BoardLoadError('notFound', notFoundMessage(boardId));

      let response;
      try {
        response = await boardWithTasksRequest(boardId);
      } catch (error) {
        throw toBoardLoadError(error, boardId);
      }

      const { board, tasks } = response;
      const lookup = await findProject(getSignedInUserId(), board.projectId);
      const project = 'project' in lookup ? lookup.project : null;

      return {
        board: {
          id: board.id,
          name: board.name,
          projectId: board.projectId,
          projectName: project?.name ?? '',
          columns: board.columns.map(toBoardColumn),
          members: project ? toProjectMembers(project) : [],
          membersUnavailable: 'unavailable' in lookup ? lookup.unavailable : undefined,
          projectRole: project?.role ?? null,
          isArchived: project?.isArchived ?? false,
          projectBoardIds: project?.boards.map((b) => b.id),
        },
        tasks: tasks.map(toTask),
      };
    },

    // The backend has no single-task query, so this reads the task from its board, as the board
    // screen does, which also gives the project and board names.
    async getTask(boardId: string, taskId: string): Promise<TaskDetails> {
      const { board, tasks } = await repository.getBoard(boardId);
      const task = tasks.find((t) => t.id.toLowerCase() === taskId.toLowerCase());
      if (!task) throw new BoardLoadError('notFound', TASK_NOT_FOUND, 'task');
      // The backend keeps the relationship as each task's parentTaskId, so a task's subtasks are
      // the board's tasks that point at it.
      const sameId = (a: string | null | undefined, b: string) => !!a && a.toLowerCase() === b.toLowerCase();
      let subtasks = tasks.filter((t) => sameId(t.parentTaskId, task.id));
      let parent = task.parentTaskId ? (tasks.find((t) => sameId(task.parentTaskId, t.id)) ?? null) : null;

      // US-14: a parent and its subtasks may be on different boards of the project. With one board,
      // the board's tasks are all of them; with more, the others are read with `tasks` filtered to
      // the project's boards, so the parent and its subtasks are found wherever they are.
      const projectBoards = board.projectBoardIds ?? [];
      const otherBoards = projectBoards.filter((id) => !sameId(id, board.id));
      if (otherBoards.length > 0) {
        try {
          const [children, elsewhere] = await Promise.all([
            tasksWhereRequest({ parentTaskId: { eq: task.id }, boardId: { in: projectBoards } }),
            task.parentTaskId && !parent ? tasksWhereRequest({ boardId: { in: otherBoards } }) : Promise.resolve([]),
          ]);
          subtasks = [...subtasks, ...children.filter((c) => !subtasks.some((s) => sameId(s.id, c.id)))];
          parent ??= elsewhere.find((t) => sameId(task.parentTaskId, t.id)) ?? null;
        } catch {
          // The board was read and access confirmed: show what it has rather than nothing.
        }
      }
      subtasks.sort((a, b) => a.number - b.number);
      const doneColumnId = board.columns.find((c) => c.category === 'DONE')?.id ?? null;
      return {
        task,
        projectName: board.projectName,
        boardName: board.name,
        subtasks,
        parent,
        doneColumnId,
        projectId: board.projectId,
        isArchived: board.isArchived ?? false,
        canEdit: !board.isArchived && board.projectRole !== 'READER',
        projectRole: board.projectRole ?? null,
        members: board.members,
        columns: board.columns,
      };
    },

    async getTaskComments(taskId, page, pageSize) {
      const result = await taskCommentsRequest(taskId, page, pageSize);
      return {
        ...result,
        items: result.items.map((item) => ({
          id: item.id,
          taskId: item.taskId,
          body: item.body,
          createdAt: item.createdAt,
          author: { id: item.author.id, email: item.author.email },
        })),
      };
    },

    async addTaskComment(taskId, body) {
      const comment = await addTaskCommentRequest(taskId, body);
      return {
        id: comment.id,
        taskId: comment.taskId,
        body: comment.body,
        createdAt: comment.createdAt,
        author: { id: comment.author.id, email: comment.author.email },
      };
    },

    async completeTask(taskId: string, doneColumnId: string) {
      try {
        return await moveTaskRequest(taskId, doneColumnId);
      } catch (error) {
        throw new CompleteTaskError(toCompleteTaskFailure(error));
      }
    },

    async getBacklog(projectId: string, query: BacklogQuery, page: number) {
      const result = await backlogRequest(backlogVariables(projectId, query, page));
      return {
        items: result.items.map(toBacklogItem),
        totalCount: result.totalCount,
        page: result.page,
        hasNextPage: result.hasNextPage,
      };
    },

    async getBacklogItemAt(projectId: string, position: number) {
      const result = await backlogRequest(backlogVariables(projectId, EMPTY_QUERY, position, 1));
      const node = result.items[0];
      return node ? toBacklogItem(node) : null;
    },

    async rankTask(taskId: string, afterTaskId: string | null) {
      await rankTaskRequest(taskId, afterTaskId);
    },

    async getWorkload(projectId: string) {
      return toProjectWorkload(await workloadRequest(projectId));
    },

    async setWorkloadThreshold(projectId: string, threshold: number) {
      return toProjectWorkload(await setWorkloadThresholdRequest(projectId, threshold));
    },

    async getSchedule(projectId: string) {
      return toProjectTimeline(await scheduleRequest(projectId));
    },

    async getForecast(projectId: string, today: string) {
      return toProjectForecast(await forecastRequest(projectId, today));
    },

    async getProjectSummary(projectId: string) {
      return toProjectProgressSummary(await projectSummaryRequest(projectId));
    },

    async searchBoardTasks(variables) {
      return boardTasksRequest(variables);
    },

    async addDependency(blockingTaskId: string, blockedTaskId: string) {
      await addTaskDependencyRequest(blockingTaskId, blockedTaskId);
    },

    // The backend's search matches titles. A term like "TES-18" or "18" can only match a key, so
    // then the project's tasks are read (up to the backend's largest page) and matched here.
    async searchTasks(projectId: string, term: string) {
      const trimmed = term.trim();
      return looksLikeKey(trimmed)
        ? searchTasksRequest(projectId, null, MAX_PAGE_SIZE)
        : searchTasksRequest(projectId, trimmed || null, 20);
    },

    async assignTask(taskId: string, userId: string) {
      return assignTaskRequest(taskId, userId);
    },

    async unassignTask(taskId: string, userId: string) {
      return unassignTaskRequest(taskId, userId);
    },

    async updateTask(taskId: string, changes: UpdateTaskChanges) {
      return updateTaskRequest(taskId, changes);
    },

    async deleteSubtask(taskId: string) {
      return deleteSubtaskRequest(taskId);
    },

    async createTask(input: CreateTaskInput) {
      try {
        return await createTaskRequest(input);
      } catch (error) {
        throw new CreateTaskError(toCreateTaskFailure(error, input));
      }
    },

    async moveTask(taskId: string, columnId: string) {
      try {
        return await moveTaskRequest(taskId, columnId);
      } catch (error) {
        throw toMoveTaskError(error);
      }
    },
  };
  return repository;
}
