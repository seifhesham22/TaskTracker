import type { NotificationDateChangeNode, NotificationNode, NotificationType } from '../api/notifications';
import { formatFullDate, isoToDateKey } from './format';

export const NOTIFICATIONS_PAGE_SIZE = 2;

export interface NotificationDateChange {
  field: 'START_DATE' | 'DUE_DATE';
  oldDate: string | null;
  newDate: string | null;
}

export interface NotificationItem {
  id: string;
  type: NotificationType;
  createdAt: string;
  actor: { id: string; email: string } | null;
  task: {
    id: string;
    readableId: string;
    title: string;
    projectId: string;
    projectName: string;
    boardId: string;
  } | null;
  dateChanges: NotificationDateChange[];
}

export interface NotificationPage {
  items: NotificationItem[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export function toNotificationItem(node: NotificationNode): NotificationItem {
  return {
    id: node.id,
    type: node.type,
    createdAt: node.createdAt,
    actor: node.actor ? { id: node.actor.id, email: node.actor.email } : null,
    task: node.task ? { ...node.task } : null,
    dateChanges: node.dateChanges.map(toNotificationDateChange),
  };
}

const toNotificationDateChange = (node: NotificationDateChangeNode): NotificationDateChange => ({
  field: node.field,
  oldDate: node.oldDate,
  newDate: node.newDate,
});

export const toNotificationPage = (page: {
  items: NotificationNode[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}): NotificationPage => ({ ...page, items: page.items.map(toNotificationItem) });

export function notificationTitle(type: NotificationType): string {
  switch (type) {
    case 'TASK_ASSIGNED': return 'You were assigned a task';
    case 'TASK_UNASSIGNED': return 'You were unassigned from a task';
    case 'BLOCKING_TASK_DONE': return 'A blocking task was completed';
    case 'BLOCKING_TASK_REOPENED': return 'A blocking task was reopened';
    case 'TASK_DATES_CHANGED': return 'Task dates were changed';
    default: return 'Task activity';
  }
}

export function notificationDescription(type: NotificationType): string {
  switch (type) {
    case 'TASK_ASSIGNED': return 'You are now assigned to this task.';
    case 'TASK_UNASSIGNED': return 'You can still open it while you remain a project member.';
    case 'BLOCKING_TASK_DONE': return 'Open the prerequisite to view its current status.';
    case 'BLOCKING_TASK_REOPENED': return 'It may block your work again. Check the current task status.';
    case 'TASK_DATES_CHANGED': return 'The saved dates for this task changed.';
    default: return 'A task update is available.';
  }
}

/** Additional context shown with a completion update, as in the supplied design. */
export function notificationSupportingNote(type: NotificationType): string | null {
  return type === 'BLOCKING_TASK_DONE' ? 'Other prerequisites may still block your work.' : null;
}

/** Use the server timestamp, formatted in the device's local time zone. */
export function formatNotificationTimestamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Time unavailable';
  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/** Task date values are days at midnight UTC: slice the date before formatting to avoid a zone shift. */
export function formatNotificationDate(value: string | null): string {
  if (value === null) return 'Not set';
  const key = isoToDateKey(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || Number.isNaN(Date.parse(`${key}T00:00:00Z`))) return 'Date unavailable';
  return formatFullDate(key);
}

export function notificationDateChangeText(change: NotificationDateChange): string {
  const field = change.field === 'START_DATE' ? 'Start date' : 'Due date';
  return `${field} changed from ${formatNotificationDate(change.oldDate)} to ${formatNotificationDate(change.newDate)}.`;
}

/** Keep backend order while removing any duplicate IDs in a response or merge. */
export function uniqueNotifications(items: NotificationItem[]): NotificationItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = item.id.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
