import type { TaskHistoryChangeNode, TaskHistoryEntryNode, TaskHistoryField, TaskHistoryPageNode } from '../api/taskHistory';
import { formatNotificationTimestamp } from './notifications';
import { formatFullDate } from './format';
import { PRIORITY_LABELS, type ColumnCategory, type TaskPriority } from './models';
import { STATUS_LABELS } from './backlog';

export const TASK_HISTORY_PAGE_SIZE = 2;

export interface TaskHistoryChange {
  field: TaskHistoryField;
  oldValue: string | null;
  newValue: string | null;
  assignee: { id: string; email: string } | null;
}

export interface TaskHistoryEntry {
  id: string;
  createdAt: string;
  actor: { id: string; email: string } | null;
  changes: TaskHistoryChange[];
}

export interface TaskHistoryPage {
  items: TaskHistoryEntry[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

const toChange = (change: TaskHistoryChangeNode): TaskHistoryChange => ({
  field: change.field,
  oldValue: change.oldValue,
  newValue: change.newValue,
  assignee: change.assignee ? { ...change.assignee } : null,
});

export function toTaskHistoryEntry(entry: TaskHistoryEntryNode): TaskHistoryEntry {
  return {
    id: entry.id,
    createdAt: entry.createdAt,
    actor: entry.actor ? { ...entry.actor } : null,
    changes: entry.changes.map(toChange),
  };
}

export function toTaskHistoryPage(page: TaskHistoryPageNode): TaskHistoryPage {
  return { ...page, items: page.items.map(toTaskHistoryEntry) };
}

const FIELD_LABELS: Record<string, string> = {
  TITLE: 'Title',
  DESCRIPTION: 'Description',
  PRIORITY: 'Priority',
  STATUS: 'Status',
  START_DATE: 'Start date',
  DUE_DATE: 'Due date',
  STORY_POINTS: 'Story points',
  ASSIGNEE_ADDED: 'Assignee added',
  ASSIGNEE_REMOVED: 'Assignee removed',
};

export function taskHistoryFieldLabel(field: TaskHistoryField): string {
  return FIELD_LABELS[field] ?? 'Task change';
}

export function taskHistoryEntryTitle(entry: Pick<TaskHistoryEntry, 'changes'>): string {
  const changes = entry.changes;
  if (changes.length === 1) {
    const change = changes[0];
    if (change.field === 'ASSIGNEE_ADDED' || change.field === 'ASSIGNEE_REMOVED') return taskHistoryFieldLabel(change.field);
    return `${taskHistoryFieldLabel(change.field)} changed`;
  }
  if (changes.length === 2) return `${changes.map((change) => taskHistoryFieldLabel(change.field)).join(' and ')} changed`;
  return `${changes.length} fields changed`;
}

function formattedDate(value: string): string {
  const day = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return 'Date unavailable';
  const parsed = new Date(`${day}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== day) return 'Date unavailable';
  return formatFullDate(day);
}

export function taskHistoryValue(field: TaskHistoryField, value: string | null): string {
  if (value === null) return 'Not set';
  switch (field) {
    case 'PRIORITY':
      return PRIORITY_LABELS[value as TaskPriority] ?? value;
    case 'STATUS':
      return STATUS_LABELS[value as ColumnCategory] ?? value;
    case 'START_DATE':
    case 'DUE_DATE':
      return formattedDate(value);
    default:
      return value;
  }
}

export function taskHistoryAssigneeText(
  change: Pick<TaskHistoryChange, 'field' | 'assignee'>,
  actor: { email: string } | null,
): string {
  const actorName = actor?.email ?? 'User unavailable';
  const assigneeName = change.assignee?.email ?? 'Unavailable user';
  if (change.field === 'ASSIGNEE_ADDED') return `${actorName} assigned ${assigneeName} to this task.`;
  return `${actorName} removed ${assigneeName} from this task.`;
}

export const formatTaskHistoryTimestamp = formatNotificationTimestamp;

/** Remove repeated entries by their real immutable ID while keeping the API's newest-first order. */
export function uniqueTaskHistoryEntries(entries: TaskHistoryEntry[]): TaskHistoryEntry[] {
  const seen = new Set<string>();
  return entries.filter((entry) => {
    const id = entry.id.toLowerCase();
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
