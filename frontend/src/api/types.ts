/**
 * US-34 Notification Types
 * 
 * Type definitions for the notifications GraphQL API contract.
 * Matches backend schema in backend/TaskTracker.API/Domain/Enums/NotificationType.cs
 */

/**
 * Notification event type - exactly 5 values matching backend C# enum
 */
export enum NotificationType {
  TASK_ASSIGNED = 'TASK_ASSIGNED',
  TASK_UNASSIGNED = 'TASK_UNASSIGNED',
  BLOCKING_TASK_DONE = 'BLOCKING_TASK_DONE',
  BLOCKING_TASK_REOPENED = 'BLOCKING_TASK_REOPENED',
  TASK_DATES_CHANGED = 'TASK_DATES_CHANGED',
}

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
