/**
 * Task history utilities - enum formatters, date formatting, and deduplication helpers.
 */

import type { TaskFieldChange, TaskHistoryEntry, TaskHistoryField, User } from '../api/types';

/**
 * Column category statuses - matches backend enum ColumnCategory.
 */
export const ColumnCategoryStatus = {
  BACKLOG: 'BACKLOG',
  TO_DO: 'TO_DO',
  IN_PROGRESS: 'IN_PROGRESS',
  DONE: 'DONE',
  CANCELLED: 'CANCELLED',
} as const;

/**
 * Task priorities - matches backend enum TaskPriority.
 */
export const TaskPriority = {
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
  CRITICAL: 'CRITICAL',
} as const;

/**
 * Format a task history field value for display.
 * Converts backend enum values to user-friendly text.
 * 
 * @param field - The field that changed
 * @param oldValue - The old value (may be null)
 * @param newValue - The new value (may be null)
 * @returns Formatted string showing the change
 */
export function formatFieldChange(change: TaskFieldChange): string;
export function formatFieldChange(
  field: TaskHistoryField,
  oldValue?: string | null,
  newValue?: string | null,
): string;
export function formatFieldChange(
  fieldOrChange: TaskHistoryField | TaskFieldChange,
  oldValue?: string | null,
  newValue?: string | null,
): string {
  const isChangeObject = typeof fieldOrChange === 'object';
  const field = isChangeObject ? fieldOrChange.field : fieldOrChange;
  const oldVal = (isChangeObject ? fieldOrChange.oldValue : oldValue) ?? undefined;
  const newVal = (isChangeObject ? fieldOrChange.newValue : newValue) ?? undefined;
  const assignee = isChangeObject ? fieldOrChange.assignee : undefined;

  switch (field) {
    case 'TITLE':
      return `TITLE: Title changed from "${oldVal ?? 'Not set'}" to "${newVal || 'Not set'}"`;

    case 'DESCRIPTION':
      return `DESCRIPTION: Description changed from "${(oldVal ?? '').substring(0, 50)}${(oldVal ?? '').length > 50 ? '...' : ''}" to "${newVal || 'Not set'}"`;

    case 'PRIORITY':
      return `PRIORITY: ${formatPriorityChange(
        isChangeObject ? fieldOrChange.oldValue : oldValue,
        isChangeObject ? fieldOrChange.newValue : newValue,
      )}`;

    case 'STATUS':
      return `STATUS: Status changed from ${oldVal ?? 'Not set'} to ${newVal || 'Not set'}`;

    case 'START_DATE':
      return formatDateChange('Start date', oldVal ?? null, newVal ?? null);

    case 'DUE_DATE':
      return formatDateChange('Due date', oldVal ?? null, newVal ?? null);

    case 'STORY_POINTS':
      return `Story points changed from "${oldVal ?? 'Not set'}" to "${newVal || 'Not set'}"`;

    case 'ASSIGNEE_ADDED':
      return assigneeAdded(assignee ?? newVal ?? null);

    case 'ASSIGNEE_REMOVED':
      return assigneeRemoved(assignee ?? oldVal ?? null);

    default:
      return '';
  }
}

/**
 * Format priority change for display.
 */
function formatPriorityChange(oldValue?: string | null, newValue?: string | null): string {
  const oldText = oldValue || 'Not set';
  const newText = newValue || 'Not set';
  
  if (oldValue === null && newValue !== null) {
    return `Priority changed from ${oldText} to ${newText}`;
  }
  
  if (newValue === null && oldValue !== null) {
    return `Priority cleared`;
  }
  
  return `Priority changed from ${oldText} to ${newText}`;
}

/**
 * Format date change for display.
 */
function formatDateChange(fieldLabel: string, oldValue?: string | null, newValue?: string | null): string {
  const oldDate = oldValue || 'Not set';
  const newDate = newValue || 'Not set';
  
  if (oldValue === null && newValue !== null) {
    return `${fieldLabel} set to ${newDate}`;
  }
  
  if (newValue === null && oldValue !== null) {
    return `${fieldLabel} cleared`;
  }
  
  return `${fieldLabel} changed from ${oldDate} to ${newDate}`;
}

/**
 * Format assignee added change for display.
 */
function assigneeAdded(assignee?: User | string | null): string {
  if (!assignee) {
    return 'ASSIGNEE_ADDED: Added assignee';
  }
  const email = typeof assignee === 'string' ? assignee : assignee.email;
  return `ASSIGNEE_ADDED: Assigned to @${email}`;
}

/**
 * Format assignee removed change for display.
 */
function assigneeRemoved(assignee?: User | string | null): string {
  if (!assignee) {
    return 'ASSIGNEE_REMOVED: Removed assignee';
  }
  const email = typeof assignee === 'string' ? assignee : assignee.email;
  return `ASSIGNEE_REMOVED: removedFrom @${email}`;
}

/**
 * Format a date string (YYYY-MM-DD) for calendar display.
 * Returns "N/A" for null values.
 */
export function formatDateForDisplay(dateString?: string | null): string {
  if (!dateString || dateString === 'null' || dateString === 'undefined') {
    return 'N/A';
  }
  
  // Parse the ISO date string (YYYY-MM-DD)
  const date = new Date(dateString);
  
  // Check if the date is valid
  if (isNaN(date.getTime())) {
    return dateString; // Return as-is if parsing fails
  }
  
  // Format as YYYY-MM-DD for calendar display (matches backend date format)
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  
  return `${year}-${month}-${day}`;
}



/**
 * Format a user email for display.
 */
export function formatUserEmail(user?: User | null): string {
  if (!user) {
    return 'Not set';
  }
  
  return user.email;
}

/**
 * Check if two history entries are the same (same ID).
 * Used for deduplication when combining data from multiple sources.
 */
export function isSameHistoryEntry(id1: string | null, id2: string | null): boolean {
  return id1 === id2;
}

/**
 * Deduplicate history entries by ID.
 * Keeps the first occurrence of each entry (newest-first order).
 */
export function deduplicateHistoryEntries(entries: readonly TaskHistoryEntry[]): readonly TaskHistoryEntry[] {
  const seenIds = new Set<string>();
  const result: TaskHistoryEntry[] = [];
  
  for (const entry of entries) {
    if (!seenIds.has(entry.id)) {
      seenIds.add(entry.id);
      result.push(entry);
    }
  }
  
  return result;
}

/**
 * Get the field label for display purposes.
 */
export function getFieldLabel(field: TaskHistoryField): string {
  switch (field) {
    case 'TITLE':
      return 'Title';
    case 'DESCRIPTION':
      return 'Description';
    case 'PRIORITY':
      return 'Priority';
    case 'STATUS':
      return 'Status';
    case 'START_DATE':
      return 'Start Date';
    case 'DUE_DATE':
      return 'Due Date';
    case 'STORY_POINTS':
      return 'Story Points';
    case 'ASSIGNEE_ADDED':
      return 'Assignee Added';
    case 'ASSIGNEE_REMOVED':
      return 'Assignee Removed';
    default:
      return field;
  }
}

/**
 * Get the human-readable status name from the backend enum value.
 */
export function getStatusName(status?: string | null): string {
  const statusMap: Record<string, string> = {
    'BACKLOG': 'Backlog',
    'TO_DO': 'To Do',
    'IN_PROGRESS': 'In Progress',
    'DONE': 'Done',
    'CANCELLED': 'Cancelled',
  };
  
  return statusMap[status || ''] || 'Not set';
}

/**
 * Get the human-readable priority name from the backend enum value.
 */
export function getPriorityName(priority?: string | null): string {
  const priorityMap: Record<string, string> = {
    'LOW': 'Low',
    'MEDIUM': 'Medium',
    'HIGH': 'High',
    'CRITICAL': 'Critical',
  };
  
  return priorityMap[priority || ''] || 'Not set';
}
