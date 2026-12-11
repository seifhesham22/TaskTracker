import type { HttpClient } from '../HttpClient';
import { ApiError } from '../errors';
import type { GraphQLResponse } from './BoardService';
import type { ProjectSummary, ProjectSummaryWithArchived } from './AuthService';
import type { CreateProjectInput } from '../../domain/models';

export const CREATE_PROJECT_MUTATION = `
  mutation CreateProject($input: CreateProjectInput!) {
    createProject(input: $input) {
      id
      key
      name
      description
      role
      boards {
        id
        name
      }
      projectMembers {
        userId
        userName
        role
      }
    }
  }
`;

export const GET_PROJECTS_QUERY = `
  query Projects($userId: UUID!, $archived: Boolean) {
    projects(userId: $userId, archived: $archived) {
      id
      key
      name
      description
      role
      isArchived
      archivedAt
      boards {
        id
        name
      }
      projectMembers {
        userId
        userName
        role
      }
    }
  }
`;

export const ARCHIVE_PROJECT_MUTATION = `
  mutation ArchiveProject($input: ArchiveProjectInput!) {
    archiveProject(input: $input) {
      id
      name
      description
      role
      isArchived
      archivedAt
      boards {
        id
        name
      }
      projectMembers {
        userId
        userName
        role
      }
    }
  }
`;

export const RESTORE_PROJECT_MUTATION = `
  mutation RestoreProject($input: RestoreProjectInput!) {
    restoreProject(input: $input) {
      id
      name
      description
      role
      isArchived
      archivedAt
      boards {
        id
        name
      }
      projectMembers {
        userId
        userName
        role
      }
    }
  }
`;

export class ProjectService {
  private readonly client: HttpClient;

  constructor(client: HttpClient) {
    this.client = client;
  }

  async createProject(input: CreateProjectInput): Promise<ProjectSummary> {
    const payloadInput: { name: string; key?: string; description?: string } = {
      name: input.name.trim(),
    };
    if (input.key?.trim()) {
      payloadInput.key = input.key.trim();
    }
    if (input.description?.trim()) {
      payloadInput.description = input.description.trim();
    }

    const response = await this.client.post<GraphQLResponse<{ createProject?: ProjectSummary | null }>>(
      '/graphql',
      {
        query: CREATE_PROJECT_MUTATION,
        variables: { input: payloadInput },
      }
    );

    if (response.errors && response.errors.length > 0) {
      const firstError = response.errors[0];
      const code = firstError.extensions?.code;
      const status = code === 'AUTH_NOT_AUTHENTICATED' ? 401 : code === 'BAD_USER_INPUT' ? 400 : 500;
      throw new ApiError(
        firstError.message || 'Couldn’t create the project. Your name is kept. Try again.',
        status,
        response.errors
      );
    }

    if (!response.data?.createProject) {
      throw new ApiError('Couldn’t create the project. Your name is kept. Try again.', 500, null);
    }

    return response.data.createProject;
  }

  async getProjects(userId: string, archived?: boolean): Promise<readonly (ProjectSummary | ProjectSummaryWithArchived)[]> {
    const variables: { userId: string; archived?: boolean } = { userId };
    if (archived !== undefined) {
      variables.archived = archived;
    }

    const response = await this.client.post<GraphQLResponse<{ projects?: (ProjectSummary | ProjectSummaryWithArchived)[] }>>(
      '/graphql',
      {
        query: GET_PROJECTS_QUERY,
        variables,
      }
    );

    if (response.errors && response.errors.length > 0) {
      const firstError = response.errors[0];
      throw new ApiError(firstError.message || 'Failed to load projects.', 400, response.errors);
    }

    return response.data?.projects ?? [];
  }

  async archiveProject(projectId: string): Promise<ProjectSummaryWithArchived> {
    const payloadInput = { projectId };

    const response = await this.client.post<GraphQLResponse<{ archiveProject?: ProjectSummaryWithArchived | null }>>(
      '/graphql',
      {
        query: ARCHIVE_PROJECT_MUTATION,
        variables: { input: payloadInput },
      }
    );

    if (response.errors && response.errors.length > 0) {
      const firstError = response.errors[0];
      const code = firstError.extensions?.code;
      
      let errorMessage = 'Failed to archive project.';
      if (code === 'AUTH_NOT_AUTHORIZED') {
        errorMessage = 'You are not authorized to archive this project. Only project owners can archive projects.';
        throw new ApiError(errorMessage, 403, response.errors);
      } else if (code === 'NOT_FOUND') {
        errorMessage = 'The project was not found or has been deleted.';
        throw new ApiError(errorMessage, 404, response.errors);
      } else if (code === 'AUTH_NOT_AUTHENTICATED') {
        errorMessage = 'Please log in to perform this action.';
        throw new ApiError(errorMessage, 401, response.errors);
      } else {
        throw new ApiError(firstError.message || 'Failed to archive project.', 500, response.errors);
      }
    }

    if (!response.data?.archiveProject) {
      throw new ApiError('Failed to archive project. The operation did not complete successfully.', 500, null);
    }

    return response.data.archiveProject;
  }

  async restoreProject(projectId: string): Promise<ProjectSummaryWithArchived> {
    const payloadInput = { projectId };

    const response = await this.client.post<GraphQLResponse<{ restoreProject?: ProjectSummaryWithArchived | null }>>(
      '/graphql',
      {
        query: RESTORE_PROJECT_MUTATION,
        variables: { input: payloadInput },
      }
    );

    if (response.errors && response.errors.length > 0) {
      const firstError = response.errors[0];
      const code = firstError.extensions?.code;
      
      let errorMessage = 'Failed to restore project.';
      if (code === 'AUTH_NOT_AUTHORIZED') {
        errorMessage = 'You are not authorized to restore this project. Only project owners can restore archived projects.';
        throw new ApiError(errorMessage, 403, response.errors);
      } else if (code === 'NOT_FOUND') {
        errorMessage = 'The project was not found or has been deleted.';
        throw new ApiError(errorMessage, 404, response.errors);
      } else if (code === 'AUTH_NOT_AUTHENTICATED') {
        errorMessage = 'Please log in to perform this action.';
        throw new ApiError(errorMessage, 401, response.errors);
      } else {
        throw new ApiError(firstError.message || 'Failed to restore project.', 500, response.errors);
      }
    }

    if (!response.data?.restoreProject) {
      throw new ApiError('Failed to restore project. The operation did not complete successfully.', 500, null);
    }

    return response.data.restoreProject;
  }
}
