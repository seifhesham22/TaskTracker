/**
 * US-34 Notification Types
 * 
 * Type definitions for the notifications GraphQL API contract.
 * Matches backend schema in backend/TaskTracker.API/Domain/Enums/NotificationType.cs
 */

/**
 * Notification event type - exactly 5 values matching backend C# enum
 */
export const NotificationType = {
  TASK_ASSIGNED: 'TASK_ASSIGNED',
  TASK_UNASSIGNED: 'TASK_UNASSIGNED',
  BLOCKING_TASK_DONE: 'BLOCKING_TASK_DONE',
  BLOCKING_TASK_REOPENED: 'BLOCKING_TASK_REOPENED',
  TASK_DATES_CHANGED: 'TASK_DATES_CHANGED',
} as const;

export type NotificationType =
  (typeof NotificationType)[keyof typeof NotificationType];

/**
 * User information for notifications - matches GraphQL contract
 */
export interface NotificationUser {
  readonly id: string; // UUID
  readonly email: string;
}

/**
 * Task reference for navigation when task is accessible - matches GraphQL contract
 */
export interface NotificationTask {
  readonly id: string; // UUID
  readonly readableId: string; // e.g., "TES-4"
  readonly title: string;
  readonly projectId: string; // UUID
  readonly projectName: string;
  readonly boardId: string; // UUID
}

/**
 * Date changes for TASK_DATES_CHANGED notifications - matches GraphQL contract
 */
export interface NotificationDateChange {
  readonly field: 'START_DATE' | 'DUE_DATE';
  readonly oldDate?: string; // ISO 8601 UTC midnight, or null
  readonly newDate?: string; // ISO 8601 UTC midnight, or null
}

/**
 * Date change information for TASK_DATES_CHANGED notifications (legacy interface)
 */
export interface DateChanges {
  startDate: string | null; // ISO date string (YYYY-MM-DD) or null if not set
  dueDate: string | null;   // ISO date string (YYYY-MM-DD) or null if not set
}

/**
 * Saved task information for opening (legacy interface)
 */
export interface SavedTask {
  id: string;           // Task ID to open
  projectId: string;    // Project ID containing the task
}

/**
 * Complete notification event from GraphQL query - matches backend contract exactly.
 * Backend uses UserNode? Actor and NotificationTaskNode? Task fields, not actorName string.
 */
export interface NotificationEvent {
  id: string; // UUID of the notification
  type: NotificationType;
  createdAt: string; // ISO 8601 UTC datetime when event occurred
  actor?: NotificationUser | null; // Who made the change (null if user removed from project, etc.)
  task?: NotificationTask | null; // The task being notified about (null if inaccessible)
  dateChanges?: readonly NotificationDateChange[] | DateChanges | []; // Array of date changes (empty for non-date-change types)
}

/**
 * Legacy notification event type - deprecated but kept for compatibility with existing components.
 * Use NotificationEvent which matches the actual GraphQL contract.
 */
export interface DeprecatedNotificationEvent {
  id: string;
  type: NotificationType;
  createdAt: string;
  actorName?: string | null; // Name of person who made the change
  task: SavedTask | null; // Task reference, null if inaccessible/archived
}

/**
 * Query response type for notifications endpoint
 */
export interface NotificationResponse {
  notifications: Array<{
    event: NotificationEvent;
  }>;
}

/**
 * Task history field - what changed in a task history entry.
 * Matches backend enum TaskHistoryField.
 */
export type TaskHistoryField =
  | 'TITLE'
  | 'DESCRIPTION'
  | 'PRIORITY'
  | 'STATUS'
  | 'START_DATE'
  | 'DUE_DATE'
  | 'STORY_POINTS'
  | 'ASSIGNEE_ADDED'
  | 'ASSIGNEE_REMOVED';

/**
 * Task history entry - one saved change of a task.
 * Matches backend type TaskHistoryEntry.
 */
export interface TaskHistoryEntry {
  readonly id: string; // UUID of the history entry
  readonly taskId: string; // UUID of the task that was changed
  readonly createdAt: string; // ISO 8601 datetime when change was saved (UTC)
  readonly actor?: User | null; // Who made the change (null if account deleted)
  readonly changes: readonly TaskFieldChange[]; // Array of field changes, never empty
}

/**
 * Task field change - one field changed in a history entry.
 * Matches backend type TaskFieldChange.
 */
export interface TaskFieldChange {
  readonly field: TaskHistoryField; // Which field changed
  readonly oldValue?: string | null; // Value before (null if not set, always null for assignee changes)
  readonly newValue?: string | null; // Value after (null if cleared, always null for assignee changes)
  readonly assignee?: User | null; // For ASSIGNEE_ADDED/ASSIGNEE_REMOVED: the member. null otherwise or if deleted.
}

/**
 * Task history page - one page of a task's history.
 * Matches backend type TaskHistoryPage.
 */
export interface TaskHistoryPage {
  readonly items: readonly TaskHistoryEntry[]; // Entries newest first, empty after last page
  readonly totalCount: number; // Total entries across all pages
  readonly totalPages: number; // 0 if task never changed
  readonly page: number; // Page number requested (1-based)
  readonly pageSize: number; // Page size requested
  readonly hasNextPage: boolean; // true if more pages exist
  readonly hasPreviousPage: boolean; // true if previous page exists
}

/**
 * User information - matches backend type User.
 * Used for actor and assignee fields in history entries.
 */
export interface User {
  readonly id: string; // UUID
  readonly email: string; // Also the user's account name
}
