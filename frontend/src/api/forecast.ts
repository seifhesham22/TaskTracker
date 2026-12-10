/**
 * Forecast query client
 * 
 * Returns project finish forecast based on remaining tasks' due dates.
 * Uses GraphQL query from backend contract.
 */

export interface ForecastQueryResult {
  projectSummary: {
    forecast: ProjectForecast;
  } | null;
}

export interface ProjectForecast {
  status: 'SUCCESS' | 'INCOMPLETE';
  plannedFinishDate: string | null; // ISO date string or null
  finishTask: TaskBrief | null;
  remainingTaskCount: number;
  incompleteReason: string | null;
  warnings: ForecastWarning[];
  missingDueDateCount: number;
  missingDueDateTasks: Array<{
    id: string;
    readableId: string;
    title: string;
  }>;
  overdueCount: number;
  overdueTasks: Array<{
    id: string;
    readableId: string;
    title: string;
    dueDate: string; // ISO date string
  }>;
  dependencyConflicts: Array<{
    blockingTask: {
      readableId: string;
      title: string;
      dueDate: string;
    };
    blockedTask: {
      readableId: string;
      title: string;
      startDate: string;
    };
    overlapDays: number;
  }>;
}

export interface TaskBrief {
  id: string;
  readableId: string;
  title: string;
}

export interface ForecastWarning {
  type: 'FORECAST_WARNING';
  message: string;
}

export async function getProjectForecast(projectId: string): Promise<ProjectForecast> {
  const response = await fetch('/api/projects/summary', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ projectId }),
  });

  if (!response.ok) {
    throw new Error(`Failed to load forecast for project ${projectId}: ${response.statusText}`);
  }

  const data = await response.json();
  
  if (!data.projectSummary) {
    throw new Error('No project summary returned');
  }

  return data.projectSummary.forecast;
}
