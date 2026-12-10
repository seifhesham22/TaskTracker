import type { SprintStatus } from '../api/services/SprintService';
import { SprintError } from '../api/services/SprintService';

export interface SprintSummary {
  readonly id: string;
  readonly boardId: string;
  readonly projectId: string;
  readonly name: string;
  readonly durationDays: number;
  readonly startDate?: string | null;
  readonly endDate?: string | null;
  readonly status: SprintStatus['PLANNED'] | SprintStatus['ACTIVE'] | SprintStatus['CLOSED'];
  readonly closedAt?: string | null;
  readonly tasksCount: number;
  readonly totalStoryPoints: number;
}

export interface SprintListItem {
  readonly sprint: SprintSummary;
  readonly boardName: string;
  readonly projectRole: string;
}

/**
 * Formats a sprint's status for display.
 */
export function formatSprintStatus(status: string): 'Planned' | 'Active' | 'Closed' | 'Unknown' {
  switch (status.toUpperCase()) {
    case 'PLANNED':
      return 'Planned';
    case 'ACTIVE':
      return 'Active';
    case 'CLOSED':
      return 'Closed';
    default:
      return 'Unknown';
  }
}

/**
 * Checks if a sprint is currently active.
 */
export function isSprintActive(status: string): boolean {
  return status.toUpperCase() === 'ACTIVE';
}

/**
 * Checks if a sprint is closed.
 */
export function isSprintClosed(status: string): boolean {
  return status.toUpperCase() === 'CLOSED';
}

/**
 * Creates an error message for a sprint API error.
 */
export function createSprintErrorMessage(error: SprintError): string {
  const message = error.message || 'An unknown sprint error occurred.';
  
  switch (error.code) {
    case 'NOT_FOUND':
      return `Sprint not found: ${message}`;
    case 'AUTH_NOT_AUTHORIZED':
      return 'You do not have permission to perform this action. Only project owners can manage sprints.';
    case 'PROJECT_ARCHIVED':
      return 'This project is archived and cannot be modified. Please restore it first.';
    case 'BAD_USER_INPUT':
      // Extract specific error details from message if possible
      return parseBadUserInputError(message);
    case 'AUTH_NOT_AUTHENTICATED':
      return 'You are not logged in or your session has expired.';
    default:
      return message;
  }
}

/**
 * Parses detailed error messages for BAD_USER_INPUT errors.
 */
function parseBadUserInputError(message: string): string {
  // Try to extract specific error reasons
  const errorTypes: Array<{ pattern: RegExp; message: string }> = [
    {
      pattern: /hasn't started yet/i,
      message: 'This sprint hasn\'t started yet. You need to start it first before closing or deleting.',
    },
    {
      pattern: /is already closed/i,
      message: 'This sprint is already closed and cannot be modified.',
    },
    {
      pattern: /already active on this board/i,
      message: 'Another sprint is already active on this board. Close or delete it first.',
    },
    {
      pattern: /is closed so its tasks can't change/i,
      message: 'This sprint is closed and its tasks cannot be modified.',
    },
    {
      pattern: /can't be deleted/i,
      message: 'This sprint is closed and cannot be deleted. Closed sprints keep their results.',
    },
    {
      pattern: /is already in/i,
      message: 'A task is already in another sprint. Remove it first.',
    },
  ];

  for (const { pattern, message: errorMessage } of errorTypes) {
    if (pattern.test(message)) {
      return errorMessage;
    }
  }

  // Return generic BAD_USER_INPUT message if no specific pattern matched
  return 'Invalid input provided. Please check your request.';
}

export const SPRINT_COPY = {
  createTitle: 'Create Sprint',
  createSubtitle: 'Add a new sprint to plan upcoming work',
  nameLabel: 'Sprint name',
  nameHelp: 'Enter a unique name (e.g., "Sprint 1", "Feature Launch"). Max 100 characters.',
  durationLabel: 'Duration',
  durationHelp: 'How many days this sprint will last. Options: 1-30 days.',
  durationPresetWeek: '1 week',
  durationPresetTwoWeeks: '2 weeks',
  durationPresetThreeWeeks: '3 weeks',
  durationPresetMonth: '4 weeks',
  startDateLabel: 'Start Date',
  endDateLabel: 'End Date',
  statusBadgePlanned: 'Planned',
  statusBadgeActive: 'Active',
  statusBadgeClosed: 'Closed',
  startButton: 'Start Sprint',
  closeButton: 'Close Sprint',
  closeButtonTitle: 'Confirm closing sprint - all unfinished tasks return to backlog',
  deleteButton: 'Delete Sprint',
  deleteButtonTitle: 'Confirm deleting sprint - all tasks return to backlog',
  sprintPlanTitle: 'Sprint Plan',
  sprintPlanSubtitle: 'Tasks planned for this sprint',
  sprintSummaryTitle: 'Sprint Summary',
  closedAtLabel: 'Closed on',
  finishedTasksCount: 'Finished tasks',
  unfinishedTasksCount: 'Unfinished tasks',
  storyPointsLabel: 'Story points',
  totalStoryPointsLabel: 'Total story points',
};
