import type { HttpClient } from '../HttpClient';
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
  readonly finishedTasks: readonly Array<{
    readonly id: string;
    readonly readableId: string;
    readonly title: string;
    readonly status: string;
  }>;
  readonly unfinishedTasks: readonly Array<{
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
  readonly tasksMovedToBacklog: readonly Array<{
    readonly id: string;
    readonly readableId: string;
    readonly title: string;
    readonly sprintId?: string | null;
  }>;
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
   * Create a new sprint on a board.
   * Only project owners can create sprints.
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
