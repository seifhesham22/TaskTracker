import { graphqlRequest } from './graphql';

/**
 * US-28: the project's planned finish estimate, the `forecast` field of the backend's
 * `projectSummary` (GetProjectForecastHandler, docs/api/forecast.md). The server calculates it from
 * the saved tasks each time it is asked; the app shows it as it is and never calculates its own.
 * Any member may read it; anyone else gets NOT_FOUND, as for a project that doesn't exist.
 *
 * Every task in it is a `Task` node, so `id` and `boardId` are there to open the task's own screen.
 */
const FORECAST_TASK_FIELDS = `
  id
  readableId
  title
  boardId
`;

export const FORECAST_QUERY = `
  query GetProjectForecast($projectId: UUID!, $today: DateTime) {
    projectSummary(projectId: $projectId) {
      projectId
      forecast(today: $today) {
        status
        plannedFinishDate
        finishTask {
          ${FORECAST_TASK_FIELDS}
        }
        remainingTaskCount
        incompleteReason
        warnings
        missingDueDateCount
        missingDueDateTasks {
          ${FORECAST_TASK_FIELDS}
        }
        overdueCount
        overdueTasks {
          ${FORECAST_TASK_FIELDS}
          dueDate
        }
        dependencyConflicts {
          blockingTask {
            ${FORECAST_TASK_FIELDS}
            dueDate
          }
          blockedTask {
            ${FORECAST_TASK_FIELDS}
            startDate
          }
          overlapDays
        }
      }
    }
  }
`;

export interface ForecastTaskNode {
  id: string;
  readableId: string;
  title: string;
  boardId: string;
}

export interface ProjectForecastNode {
  status: string;
  /** Midnight UTC of the saved day, e.g. "2026-12-16T00:00:00Z", or null. */
  plannedFinishDate: string | null;
  finishTask: ForecastTaskNode | null;
  remainingTaskCount: number;
  incompleteReason: string | null;
  warnings: string[];
  missingDueDateCount: number;
  missingDueDateTasks: ForecastTaskNode[];
  overdueCount: number;
  overdueTasks: (ForecastTaskNode & { dueDate: string | null })[];
  dependencyConflicts: {
    blockingTask: ForecastTaskNode & { dueDate: string | null };
    blockedTask: ForecastTaskNode & { startDate: string | null };
    overlapDays: number;
  }[];
}

export interface ProjectSummaryForecastNode {
  projectId: string;
  forecast: ProjectForecastNode;
}

/**
 * `today` is the viewer's own calendar day as midnight UTC (`2026-12-07T00:00:00Z`): only the
 * overdue flags depend on it.
 */
export async function forecastRequest(projectId: string, today: string): Promise<ProjectSummaryForecastNode> {
  const data = await graphqlRequest<{ projectSummary: ProjectSummaryForecastNode }>(FORECAST_QUERY, { projectId, today });
  return data.projectSummary;
}
