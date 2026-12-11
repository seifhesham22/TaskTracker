import type { HttpClient } from '../HttpClient';
import type { BacklogItem } from '../../domain/models';
/**
 * Sprint service for managing sprint lifecycle (create, start, close, delete).
 * Follows the GraphQL API contract from backend docs.
 */

export interface CreateSprintInput {
  readonly boardId: string;
  readonly name: string;
  readonly durationDays: number;
}

export interface CreateSprintResult {
  readonly id: string;
  readonly boardId: string;
  readonly projectId: string;
  readonly name: string;
  readonly durationDays: number;
  readonly startDate?: string | null;
  readonly endDate?: string | null;
  readonly status: 'PLANNED' | 'ACTIVE' | 'CLOSED';
}

export interface StartSprintInput {
  readonly sprintId: string;
}

export interface StartSprintResult {
  readonly id: string;
  readonly boardId: string;
  readonly projectId: string;
  readonly name: string;
  readonly durationDays: number;
  readonly startDate: string;
  readonly endDate: string;
  readonly status: 'ACTIVE';
}

export interface CloseSprintInput {
  readonly sprintId: string;
}

export interface CloseSprintResult {
  readonly id: string;
  readonly boardId: string;
  readonly projectId: string;
  readonly name: string;
  readonly durationDays: number;
  readonly startDate?: string | null;
  readonly endDate?: string | null;
  readonly status: 'CLOSED';
  readonly closedAt: string;
  readonly finishedTasks: ReadonlyArray<{
    readonly id: string;
    readonly readableId: string;
    readonly title: string;
    readonly status: string;
  }>;
  readonly unfinishedTasks: ReadonlyArray<{
    readonly id: string;
    readonly readableId: string;
    readonly title: string;
    readonly status: string;
    readonly sprintId?: string | null;
  }>;
}

export interface DeleteSprintInput {
  readonly sprintId: string;
}

export interface DeleteSprintResult {
  readonly deletedSprintId: string;
  readonly tasksMovedToBacklog: ReadonlyArray<{
    readonly id: string;
    readonly readableId: string;
    readonly title: string;
    readonly sprintId?: string | null;
  }>;
}

export interface AddTasksToSprintInput {
  readonly boardId: string;
  readonly sprintId: string;
  readonly taskIds: readonly string[];
}

export interface AddTasksToSprintResult {
  readonly sprintId: string;
  readonly addedTaskCount: number;
  readonly tasks: ReadonlyArray<{
    readonly id: string;
    readonly readableId: string;
    readonly title: string;
    readonly status: string;
  }>;
}

export interface RemoveTasksFromSprintInput {
  readonly boardId: string;
  readonly sprintId: string;
  readonly taskIds: readonly string[];
}

export interface RemoveTasksFromSprintResult {
  readonly sprintId: string;
  readonly removedTaskCount: number;
  readonly tasks: ReadonlyArray<{
    readonly id: string;
    readonly readableId: string;
    readonly title: string;
    readonly sprintId?: string | null;
  }>;
}

export interface SprintSummary {
  readonly id: string;
  readonly boardId: string;
  readonly projectId: string;
  readonly name: string;
  readonly durationDays: number;
  readonly startDate?: string | null;
  readonly endDate?: string | null;
  readonly status: 'PLANNED' | 'ACTIVE' | 'CLOSED';
  readonly closedAt?: string | null;
  readonly tasksCount: number;
  readonly totalStoryPoints: number;
}

export interface SprintListItem {
  readonly sprint: SprintSummary;
  readonly boardName: string;
  readonly projectRole: string;
}

export interface LoadTargetSprintInput {
  readonly projectId: string;
  readonly boardId: string;
  readonly sprintId: string;
}

export interface LoadTargetSprintResult {
  readonly sprint: SprintSummary | null;
  readonly accessState: 'permitted' | 'unavailable' | 'revoked' | 'session_expired';
}

export interface LoadBacklogForSprintInput {
  readonly boardId: string;
  readonly page?: number;
  readonly pageSize?: number;
}

export interface BacklogItemWithBoardInfo extends BacklogItem {
  readonly sprintId?: string | null;
}

export interface PagedBacklogResult {
  readonly items: readonly BacklogItemWithBoardInfo[];
  readonly totalCount: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
  readonly hasNextPage: boolean;
  readonly hasPreviousPage: boolean;
}

export interface SprintStatus {
  readonly PLANNED: 'PLANNED';
  readonly ACTIVE: 'ACTIVE';
  readonly CLOSED: 'CLOSED';
}

export class SprintService {
  private readonly httpClient: HttpClient;

  constructor(httpClient: HttpClient) {
    this.httpClient = httpClient;
  }

  /**
   * Load a PLANNED or ACTIVE sprint with its assigned tasks and totalStoryPoints.
   */
  async loadTargetSprint(
    input: LoadTargetSprintInput,
  ): Promise<LoadTargetSprintResult> {
    const query = `
      query LoadTargetSprint($projectId: UUID!, $boardId: UUID!, $sprintId: UUID!) {
        sprint(id: $sprintId) {
          id
          boardId
          projectId
          name
          durationDays
          startDate
          endDate
          status
          closedAt
          tasks {
            id
            readableId
            number
            title
            status
            storyPoints
          }
          totalStoryPoints
        }
      }
    `;

    const result = await this.httpClient.post<GraphQLResponse<{ sprint: SprintSummary | null }>>(
      '/graphql',
      { query, variables: { projectId: input.projectId, boardId: input.boardId || '', sprintId: input.sprintId || '' } },
    );

    if (result.errors && result.errors.length > 0) {
      const firstError = result.errors[0];
      const code = firstError.extensions?.code;
      if (code === 'NOT_FOUND') {
        throw new SprintError(firstError.message || 'Sprint not found', 'NOT_FOUND');
      }
      if (code === 'AUTH_NOT_AUTHORIZED' || code === 'FORBIDDEN') {
        throw new SprintError(firstError.message || 'Not authorized', 'AUTH_NOT_AUTHORIZED');
      }
      if (code === 'AUTH_NOT_AUTHENTICATED') {
        throw new SprintError(firstError.message || 'Not authenticated', 'AUTH_NOT_AUTHENTICATED');
      }
      throw new SprintError(firstError.message || 'Failed to load sprint', code);
    }

    return {
      sprint: null, // Will be populated by caller after checking status
      accessState: result.errors ? 'unavailable' : 'permitted',
    };
  }

  /**
   * Load paged/ordered unassigned backlog tasks for a board.
   */
  async loadBacklogForSprint(
    input: LoadBacklogForSprintInput,
  ): Promise<PagedBacklogResult> {
    const query = `
      query LoadBacklog($boardId: UUID!, $page: Int!, $pageSize: Int!) {
        backlog(boardId: $boardId, page: $page, pageSize: $pageSize) {
          items {
            id
            readableId
            number
            title
            description
            status
            column {
              name
            }
            priority
            storyPoints
            assignees {
              id
              userName
            }
            blocks {
              readableId
            }
            blockedBy {
              readableId
            }
          }
          totalCount
          page
          pageSize
          totalPages
          hasNextPage
          hasPreviousPage
        }
      }
    `;

    const result = await this.httpClient.post<GraphQLResponse<{ backlog: PagedBacklogResult }>>(
      '/graphql',
      {
        query,
        variables: { boardId: input.boardId || '', page: input.page ?? 1, pageSize: input.pageSize ?? 20 },
      },
    );

    if (result.errors && result.errors.length > 0) {
      const firstError = result.errors[0];
      throw new SprintError(firstError.message || 'Failed to load backlog', 'BAD_USER_INPUT');
    }

    return (
      result.data?.backlog ?? {
        items: [],
        totalCount: 0,
        page: input.page ?? 1,
        pageSize: input.pageSize ?? 20,
        totalPages: 0,
        hasNextPage: false,
        hasPreviousPage: false,
      }
    );
  }

  /**
   * Add tasks from backlog to a PLANNED or ACTIVE sprint.
   */
  async addTasksToSprint(
    input: { boardId: string; sprintId: string; taskIds: readonly string[] },
  ): Promise<AddTasksToSprintResult> {
    const mutation = `
      mutation AddTasksToSprint($input: AddTasksToSprintBatchInput!) {
        addTasksToSprint(input: $input) {
          sprintId
          addedTaskCount
          tasks {
            id
            readableId
            title
            status
          }
        }
      }
    `;

    const result = await this.httpClient.post<GraphQLResponse<{ addTasksToSprint: AddTasksToSprintResult }>>(
      '/graphql',
      {
        query: mutation,
        variables: { input: { boardId: input.boardId || '', sprintId: input.sprintId, taskIds: input.taskIds } },
      },
    );

    if (result.errors && result.errors.length > 0) {
      const firstError = result.errors[0];
      const code = firstError.extensions?.code;
      if (code === 'NOT_FOUND') {
        throw new SprintError(firstError.message || 'Target sprint not found', 'NOT_FOUND');
      }
      if (code === 'AUTH_NOT_AUTHORIZED' || code === 'FORBIDDEN') {
        throw new SprintError(firstError.message || 'Not authorized', 'AUTH_NOT_AUTHORIZED');
      }
      if (code === 'PROJECT_ARCHIVED') {
        throw new SprintError(firstError.message || 'Project is archived', 'PROJECT_ARCHIVED');
      }
      if (code === 'BAD_USER_INPUT') {
        throw new SprintError(firstError.message || 'Invalid input', 'BAD_USER_INPUT');
      }
      throw new SprintError(firstError.message || 'Failed to add tasks', 'BAD_USER_INPUT');
    }

    const resultData = result.data?.addTasksToSprint;
    if (!resultData) {
      throw new SprintError('Add tasks to sprint failed: no data returned', 'BAD_USER_INPUT');
    }

    return resultData;
  }

  /**
   * Remove tasks from a sprint back to the backlog.
   */
  async removeTasksFromSprint(
    input: { boardId: string; sprintId: string; taskIds: readonly string[] },
  ): Promise<RemoveTasksFromSprintResult> {
    const mutation = `
      mutation RemoveTasksFromSprint($input: RemoveTasksFromSprintBatchInput!) {
        removeTasksFromSprint(input: $input) {
          sprintId
          removedTaskCount
          tasks {
            id
            readableId
            title
            status
          }
        }
      }
    `;

    const result = await this.httpClient.post<GraphQLResponse<{ removeTasksFromSprint: RemoveTasksFromSprintResult }>>(
      '/graphql',
      {
        query: mutation,
        variables: { input: { boardId: input.boardId || '', sprintId: input.sprintId, taskIds: input.taskIds } },
      },
    );

    if (result.errors && result.errors.length > 0) {
      const firstError = result.errors[0];
      const code = firstError.extensions?.code;
      if (code === 'NOT_FOUND') {
        throw new SprintError(firstError.message || 'Sprint not found', 'NOT_FOUND');
      }
      if (code === 'AUTH_NOT_AUTHORIZED' || code === 'FORBIDDEN') {
        throw new SprintError(firstError.message || 'Not authorized', 'AUTH_NOT_AUTHORIZED');
      }
      if (code === 'PROJECT_ARCHIVED') {
        throw new SprintError(firstError.message || 'Project is archived', 'PROJECT_ARCHIVED');
      }
      if (code === 'BAD_USER_INPUT') {
        throw new SprintError(firstError.message || 'Invalid input', 'BAD_USER_INPUT');
      }
      throw new SprintError(firstError.message || 'Failed to remove tasks', 'BAD_USER_INPUT');
    }

    const resultData = result.data?.removeTasksFromSprint;
    if (!resultData) {
      throw new SprintError('Remove tasks from sprint failed: no data returned', 'BAD_USER_INPUT');
    }

    return resultData;
  }

  /**
   * Add tasks from backlog to a PLANNED or ACTIVE sprint.
   */
  async createSprint(
    input: CreateSprintInput,
  ): Promise<CreateSprintResult> {
    const mutation = `
      mutation CreateSprint($input: CreateSprintInput!) {
        createSprint(input: $input) {
          id
          boardId
          projectId
          name
          durationDays
          startDate
          endDate
          status
        }
      }
    `;

    const result = await this.httpClient.post<
      GraphQLResponse<{ createSprint: CreateSprintResult }>
    >('/graphql', {
      query: mutation,
      variables: { input },
    });

    if (result.errors && result.errors.length > 0) {
      const firstError = result.errors[0];
      throw new SprintError(
        firstError.message || 'Failed to create sprint.',
        firstError.extensions?.code,
      );
    }

    if (!result.data?.createSprint) {
      throw new SprintError('Create sprint failed: no data returned.');
    }

    return result.data.createSprint;
  }

  /**
   * Start a planned sprint and set its dates.
   * Only project owners can start sprints.
   */
  async startSprint(
    input: StartSprintInput,
  ): Promise<StartSprintResult> {
    const mutation = `
      mutation StartSprint($input: StartSprintInput!) {
        startSprint(input: $input) {
          id
          boardId
          projectId
          name
          durationDays
          startDate
          endDate
          status
        }
      }
    `;

    const result = await this.httpClient.post<
      GraphQLResponse<{ startSprint: StartSprintResult }>
    >('/graphql', {
      query: mutation,
      variables: { input },
    });

    if (result.errors && result.errors.length > 0) {
      const firstError = result.errors[0];
      throw new SprintError(
        firstError.message || 'Failed to start sprint.',
        firstError.extensions?.code,
      );
    }

    if (!result.data?.startSprint) {
      throw new SprintError('Start sprint failed: no data returned.');
    }

    return result.data.startSprint;
  }

  /**
   * Close an active sprint and save results.
   * Only project owners can close sprints.
   * Tasks in DONE columns stay in the sprint, others go back to backlog.
   */
  async closeSprint(
    input: CloseSprintInput,
  ): Promise<CloseSprintResult> {
    const mutation = `
      mutation CloseSprint($input: CloseSprintInput!) {
        closeSprint(input: $input) {
          id
          boardId
          projectId
          name
          durationDays
          startDate
          endDate
          status
          closedAt
          finishedTasks {
            id
            readableId
            title
            status
          }
          unfinishedTasks {
            id
            readableId
            title
            status
            sprintId
          }
        }
      }
    `;

    const result = await this.httpClient.post<
      GraphQLResponse<{ closeSprint: CloseSprintResult }>
    >('/graphql', {
      query: mutation,
      variables: { input },
    });

    if (result.errors && result.errors.length > 0) {
      const firstError = result.errors[0];
      throw new SprintError(
        firstError.message || 'Failed to close sprint.',
        firstError.extensions?.code,
      );
    }

    if (!result.data?.closeSprint) {
      throw new SprintError('Close sprint failed: no data returned.');
    }

    return result.data.closeSprint;
  }

  /**
   * Delete a planned or active sprint.
   * All tasks go back to backlog regardless of status.
   * Only project owners can delete sprints.
   */
  async deleteSprint(
    input: DeleteSprintInput,
  ): Promise<DeleteSprintResult> {
    const mutation = `
      mutation DeleteSprint($input: DeleteSprintInput!) {
        deleteSprint(input: $input) {
          deletedSprintId
          tasksMovedToBacklog {
            id
            readableId
            title
            sprintId
          }
        }
      }
    `;

    const result = await this.httpClient.post<
      GraphQLResponse<{ deleteSprint: DeleteSprintResult }>
    >('/graphql', {
      query: mutation,
      variables: { input },
    });

    if (result.errors && result.errors.length > 0) {
      const firstError = result.errors[0];
      throw new SprintError(
        firstError.message || 'Failed to delete sprint.',
        firstError.extensions?.code,
      );
    }

    if (!result.data?.deleteSprint) {
      throw new SprintError('Delete sprint failed: no data returned.');
    }

    return result.data.deleteSprint;
  }
}

interface GraphQLErrorPayload {
  message?: string;
  extensions?: {
    code?: string;
  };
}

interface GraphQLResponse<T> {
  data?: T;
  errors?: GraphQLErrorPayload[];
}

export class SprintError extends Error {
  readonly code?: string;

  constructor(message: string, code?: string) {
    super(message);
    this.name = 'SprintError';
    this.code = code;
  }
}
