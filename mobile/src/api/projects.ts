import { PROJECT_FIELDS, type ProjectNode } from './boards';
import { graphqlRequest } from './graphql';
import type { ProjectLifecycleResult } from '../domain/models';

/**
 * Creates a project owned by the signed-in user: the backend takes the owner from the token, makes
 * the key from the name, and saves the project, the Owner membership and a first board together.
 */
export const CREATE_PROJECT_MUTATION = `
  mutation CreateProject($input: CreateProjectInput!) {
    createProject(input: $input) {
      ${PROJECT_FIELDS}
    }
  }
`;

export async function createProjectRequest(name: string): Promise<ProjectNode> {
  const data = await graphqlRequest<{ createProject: ProjectNode }>(CREATE_PROJECT_MUTATION, { input: { name } });
  return data.createProject;
}

export const ARCHIVE_PROJECT_MUTATION = `
  mutation ArchiveProject($input: ArchiveProjectInput!) {
    archiveProject(input: $input) { id key name role isArchived archivedAt }
  }
`;

export const RESTORE_PROJECT_MUTATION = `
  mutation RestoreProject($input: RestoreProjectInput!) {
    restoreProject(input: $input) { id key name role isArchived archivedAt }
  }
`;

export async function archiveProjectRequest(projectId: string): Promise<ProjectLifecycleResult> {
  const data = await graphqlRequest<{ archiveProject: ProjectLifecycleResult }>(ARCHIVE_PROJECT_MUTATION, { input: { projectId } });
  return data.archiveProject;
}

export async function restoreProjectRequest(projectId: string): Promise<ProjectLifecycleResult> {
  const data = await graphqlRequest<{ restoreProject: ProjectLifecycleResult }>(RESTORE_PROJECT_MUTATION, { input: { projectId } });
  return data.restoreProject;
}
