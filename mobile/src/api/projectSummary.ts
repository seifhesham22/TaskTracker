import type { ColumnCategory } from '../domain/models';
import { graphqlRequest } from './graphql';

/**
 * The backend's saved, project-wide status totals. This query deliberately leaves out `forecast`
 * so the progress summary does not request or implement the US-28 finish estimate.
 */
export const PROJECT_SUMMARY_QUERY = `
  query GetProjectSummary($projectId: UUID!) {
    projectSummary(projectId: $projectId) {
      projectId
      totalCount
      subtaskCount
      statuses {
        status
        count
        subtaskCount
        percent
      }
    }
  }
`;

export interface ProjectStatusCountNode {
  status: ColumnCategory;
  count: number;
  subtaskCount: number;
  percent: number;
}

export interface ProjectSummaryNode {
  projectId: string;
  totalCount: number;
  subtaskCount: number;
  statuses: ProjectStatusCountNode[];
}

export async function projectSummaryRequest(projectId: string): Promise<ProjectSummaryNode> {
  const data = await graphqlRequest<{ projectSummary: ProjectSummaryNode }>(PROJECT_SUMMARY_QUERY, { projectId });
  return data.projectSummary;
}
