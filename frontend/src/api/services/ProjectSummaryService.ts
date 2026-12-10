import type { HttpClient } from '../HttpClient';
import type { GraphQLResponse } from './BoardService';

/**
 * Project summary response types matching the backend API contract.
 * See: backend/docs/api/queries/projectSummary.md and backend/docs/api/types.md
 */

export interface StatusCount {
  readonly status: 'BACKLOG' | 'TO_DO' | 'IN_PROGRESS' | 'DONE' | 'CANCELLED';
  readonly count: number;
  readonly subtaskCount: number;
  readonly percent: number;
}

export interface ForecastTaskBrief {
  readonly id: string;
  readonly readableId: string;
  readonly title: string;
}

export interface ProjectForecast {
  status: 'SUCCESS' | 'INCOMPLETE' | 'NO_REMAINING_WORK';
  plannedFinishDate?: string; // ISO date string when calculated, undefined otherwise
  finishTask?: ForecastTaskBrief | null;
  remainingTaskCount: number;
  incompleteReason?: string | null;
  warnings?: Array<{ type: string; message: string }>;
  missingDueDateCount: number;
  missingDueDateTasks: Array<{ id: string; readableId: string; title: string }>;
  overdueCount: number;
  overdueTasks: Array<{ id: string; readableId: string; title: string; dueDate: string }>;
  dependencyConflicts: Array<{
    blockingTask: { readableId: string; title: string; dueDate: string };
    blockedTask: { readableId: string; title: string; startDate: string };
    overlapDays: number;
  }>;
}

export interface ProjectSummary {
  readonly projectId: string;
  readonly totalCount: number;
  readonly subtaskCount: number;
  readonly statuses: readonly StatusCount[];
  forecast?: ProjectForecast | null;
}

type RawProjectSummary = {
  projectId: string;
  totalCount: number;
  subtaskCount: number;
  statuses: readonly StatusCount[];
  forecast: ProjectForecast | null;
};

/**
 * Service for fetching project summary data.
 * See backend docs:
 * - Queries: backend/docs/api/queries/projectSummary.md
 * - Types: backend/docs/api/types.md
 * - Forecast details: backend/docs/api/forecast.md
 */
export class ProjectSummaryService {
  private readonly client: HttpClient;

  constructor(client: HttpClient) {
    this.client = client;
  }

  public async fetchProjectSummary(projectId: string): Promise<ProjectSummary | null> {
    const query = `
      query ProjectSummary($projectId: UUID!) {
        projectSummary(projectId: $projectId) {
          projectId
          totalCount
          subtaskCount
          statuses { status count subtaskCount percent }
          forecast {
            status
            plannedFinishDate
            finishTask { id readableId title }
            remainingTaskCount
            incompleteReason
            warnings { type message }
            missingDueDateCount
            missingDueDateTasks { id readableId title }
            overdueCount
            overdueTasks { id readableId title dueDate }
            dependencyConflicts { blockingTask { readableId title dueDate } blockedTask { readableId title startDate } overlapDays }
          }
        }
      }
    `;

    const variables = { projectId };

    const response = await this.client.post<GraphQLResponse<{ projectSummary?: ProjectSummary | null }>>(
      '/graphql',
      { query, variables }
    );

    if (response.errors && response.errors.length > 0) {
      // Handle NOT_FOUND for projects the user isn't a member of
      const firstError = response.errors[0];
      if (firstError.extensions?.code === 'NOT_FOUND') {
        return null;
      }
      throw new Error(firstError.message || 'Failed to fetch project summary');
    }

    const data = response.data?.projectSummary;
    return data ?? null;
  }
}
