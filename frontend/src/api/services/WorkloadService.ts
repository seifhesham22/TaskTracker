import type { HttpClient } from '../HttpClient';
import { ApiError } from '../errors';
import type { GraphQLResponse } from './BoardService';
import type {
  ColumnCategory,
  MemberWorkloadItem,
  ProjectRole,
  ProjectWorkloadData,
  TaskPriority,
  WorkloadTaskItem,
} from '../../domain/models';

interface RawWorkloadTask {
  readonly id: string;
  readonly readableId: string;
  readonly number: number;
  readonly boardId: string;
  readonly title: string;
  readonly description?: string | null;
  readonly status: ColumnCategory;
  readonly columnId?: string;
  readonly priority?: TaskPriority | null;
}

interface RawMemberWorkload {
  readonly userId: string;
  readonly userName: string;
  readonly role: ProjectRole;
  readonly openTaskCount: number;
  readonly isOverloaded?: boolean;
  readonly openTasks: readonly RawWorkloadTask[];
}

interface RawProjectWorkload {
  readonly averageOpenTasks: number;
  readonly workloadThreshold: number;
  readonly members: readonly RawMemberWorkload[];
  readonly unassigned: readonly RawWorkloadTask[];
}

export const WORKLOAD_QUERY = `
  query Workload($projectId: UUID!) {
    workload(projectId: $projectId) {
      averageOpenTasks
      workloadThreshold
      members {
        userId
        userName
        role
        openTaskCount
        isOverloaded
        openTasks {
          id
          readableId
          number
          boardId
          title
          description
          status
          columnId
          priority
        }
      }
      unassigned {
        id
        readableId
        number
        boardId
        title
        description
        status
        columnId
        priority
      }
    }
  }
`;

export interface SetWorkloadThresholdInput {
  readonly projectId: string;
  readonly threshold: number;
}

export interface SetWorkloadThresholdResponse {
  readonly workloadThreshold: number;
  readonly members: readonly RawMemberWorkload[];
}

export const SET_WORKLOAD_THRESHOLD_MUTATION = `
  mutation SetWorkloadThreshold($input: SetWorkloadThresholdInput!) {
    setWorkloadThreshold(input: $input) {
      workloadThreshold
      members {
        userId
        userName
        role
        openTaskCount
        isOverloaded
      }
    }
  }
`;

export class WorkloadService {
  private readonly client: HttpClient;

  constructor(client: HttpClient) {
    this.client = client;
  }

  public async getWorkload(projectId: string): Promise<ProjectWorkloadData> {
    const response = await this.client.post<GraphQLResponse<{ workload: RawProjectWorkload }>>(
      '/graphql',
      {
        query: WORKLOAD_QUERY,
        variables: { projectId },
      }
    );

    if (response.errors && response.errors.length > 0) {
      const firstError = response.errors[0];
      const code = firstError.extensions?.code;
      if (code === 'NOT_FOUND') {
        throw new ApiError(firstError.message, 404, response.errors);
      }
      if (code === 'AUTH_NOT_AUTHORIZED' || code === 'FORBIDDEN') {
        throw new ApiError(firstError.message, 403, response.errors);
      }
      if (code === 'BAD_USER_INPUT') {
        throw new ApiError(firstError.message, 400, response.errors);
      }
      if (code === 'PROJECT_ARCHIVED') {
        throw new ApiError(firstError.message, 423, response.errors);
      }
      if (code === 'AUTH_NOT_AUTHENTICATED') {
        throw new ApiError(firstError.message, 401, response.errors);
      }
      throw new ApiError(firstError.message, 500, response.errors);
    }

    const raw = response.data?.workload;
    if (!raw) {
      throw new ApiError('Failed to load project workload.', 500, null);
    }

    const mappedMembers: MemberWorkloadItem[] = raw.members.map((m) => ({
      userId: m.userId,
      userName: m.userName,
      role: m.role,
      openTaskCount: m.openTaskCount,
      isOverloaded: m.isOverloaded,
      workloadThreshold: raw.workloadThreshold,
      openTasks: m.openTasks.map(this.mapTask),
    }));

    // Ensure deterministic sort descending by openTaskCount with name tie-breaker
    mappedMembers.sort((a, b) => {
      if (b.openTaskCount !== a.openTaskCount) {
        return b.openTaskCount - a.openTaskCount;
      }
      return a.userName.localeCompare(b.userName);
    });

    const mappedUnassigned: WorkloadTaskItem[] = raw.unassigned.map(this.mapTask);

    const totalOpenTasks =
      mappedMembers.reduce((sum, m) => sum + m.openTaskCount, 0) + mappedUnassigned.length;

    return {
      averageOpenTasks: raw.averageOpenTasks,
      workloadThreshold: raw.workloadThreshold,
      isOverloaded: mappedMembers.some((m) => Boolean(m.isOverloaded)),
      members: mappedMembers,
      unassigned: mappedUnassigned,
      totalOpenTasks,
    };
  }

  private mapTask(raw: RawWorkloadTask): WorkloadTaskItem {
    return {
      id: raw.id,
      readableId: raw.readableId,
      number: raw.number,
      boardId: raw.boardId,
      title: raw.title,
      description: raw.description ?? null,
      status: raw.status,
      columnId: raw.columnId,
      priority: raw.priority ?? null,
    };
  }

  public async setWorkloadThreshold(
    input: SetWorkloadThresholdInput
  ): Promise<SetWorkloadThresholdResponse> {
    const response = await this.client.post<GraphQLResponse<{ setWorkloadThreshold: SetWorkloadThresholdResponse }>>(
      '/graphql',
      {
        query: SET_WORKLOAD_THRESHOLD_MUTATION,
        variables: input,
      }
    );

    if (response.errors && response.errors.length > 0) {
      const firstError = response.errors[0];
      const code = firstError.extensions?.code;
      if (code === 'NOT_FOUND') {
        throw new ApiError(firstError.message, 404, response.errors);
      }
      if (code === 'AUTH_NOT_AUTHORIZED' || code === 'FORBIDDEN') {
        throw new ApiError(firstError.message, 403, response.errors);
      }
      if (code === 'BAD_USER_INPUT') {
        throw new ApiError(firstError.message, 400, response.errors);
      }
      if (code === 'PROJECT_ARCHIVED') {
        throw new ApiError(firstError.message, 423, response.errors);
      }
      if (code === 'AUTH_NOT_AUTHENTICATED') {
        throw new ApiError(firstError.message, 401, response.errors);
      }
      throw new ApiError(firstError.message, 500, response.errors);
    }

    const result = response.data?.setWorkloadThreshold;
    if (!result) {
      throw new ApiError('Failed to set workload threshold.', 500, null);
    }

    return result;
  }
}
