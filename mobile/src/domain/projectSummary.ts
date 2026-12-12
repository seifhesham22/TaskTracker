import type { ProjectStatusCountNode, ProjectSummaryNode } from '../api/projectSummary';
import { ApiError, ConfigurationError } from '../api/client';
import { GraphQLResponseError, NetworkError } from '../api/graphql';
import type { ColumnCategory } from './models';

/** Keep the same status values and order as board columns and the project backlog. */
export const PROJECT_PROGRESS_STATUSES: readonly ColumnCategory[] = [
  'BACKLOG',
  'TO_DO',
  'IN_PROGRESS',
  'DONE',
  'CANCELLED',
];

export const PROJECT_PROGRESS_LABELS: Record<ColumnCategory, string> = {
  BACKLOG: 'Backlog',
  TO_DO: 'To do',
  IN_PROGRESS: 'In progress',
  DONE: 'Done',
  CANCELLED: 'Cancelled',
};

export interface ProjectProgressSummary extends ProjectSummaryNode {
  statuses: ProjectStatusCountNode[];
}

export class UnusableProjectSummaryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnusableProjectSummaryError';
  }
}

/** Reorder the backend values for display without calculating or changing any returned total. */
export function toProjectProgressSummary(node: ProjectSummaryNode): ProjectProgressSummary {
  const counts = new Map(node.statuses.map((entry) => [entry.status, entry]));
  if (node.statuses.length !== PROJECT_PROGRESS_STATUSES.length || PROJECT_PROGRESS_STATUSES.some((status) => !counts.has(status))) {
    throw new UnusableProjectSummaryError('The server returned an incomplete project summary.');
  }
  return {
    projectId: node.projectId,
    totalCount: node.totalCount,
    subtaskCount: node.subtaskCount,
    statuses: PROJECT_PROGRESS_STATUSES.map((status) => counts.get(status)!),
  };
}

export const PROJECT_SUMMARY_SUBTITLE = (projectName: string) =>
  projectName ? `${projectName} · All boards` : 'All boards';
export const PROJECT_SUMMARY_LOADING = 'Loading project totals…';
export const PROJECT_SUMMARY_LOAD_FAILED = "Couldn't load the summary. No totals are available.";
export const PROJECT_SUMMARY_REFRESH_FAILED = "Couldn't refresh. These are the last loaded totals.";
export const PROJECT_SUMMARY_UPDATED = 'Project totals updated from saved tasks.';
export const PROJECT_SUMMARY_REFRESHED = 'Project totals refreshed.';
export const PROJECT_SUMMARY_EMPTY = 'No tasks yet. Counts are zero, not an error.';

export function projectSummaryErrorMessage(error: unknown): string {
  if (error instanceof ConfigurationError) return error.message;
  if (error instanceof NetworkError) return "Couldn't reach the server. No totals are available.";
  if (error instanceof GraphQLResponseError || error instanceof ApiError) return PROJECT_SUMMARY_LOAD_FAILED;
  return PROJECT_SUMMARY_LOAD_FAILED;
}

export function statusPercentLabel(percent: number): string {
  // `percent` is the backend's rounded value; this only removes trailing zeroes for readability.
  return `${Number(percent.toFixed(2))}%`;
}

export const projectTaskCountLabel = (count: number) => `${count} ${count === 1 ? 'item' : 'items'}`;

export function sameProjectProgress(a: ProjectProgressSummary, b: ProjectProgressSummary): boolean {
  return (
    a.projectId.toLowerCase() === b.projectId.toLowerCase() &&
    a.totalCount === b.totalCount &&
    a.subtaskCount === b.subtaskCount &&
    a.statuses.every((entry, index) => {
      const other = b.statuses[index];
      return (
        entry.status === other.status &&
        entry.count === other.count &&
        entry.subtaskCount === other.subtaskCount &&
        entry.percent === other.percent
      );
    })
  );
}
