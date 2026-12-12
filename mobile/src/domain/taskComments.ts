import { ApiError, ConfigurationError } from '../api/client';
import { GraphQLResponseError, NetworkError } from '../api/graphql';
import type { TaskCommentNode, TaskCommentPageNode } from '../api/taskComments';

export const TASK_COMMENT_PAGE_SIZE = 20;
export const MAX_TASK_COMMENT_LENGTH = 10_000;

export interface TaskComment {
  id: string;
  taskId: string;
  body: string;
  createdAt: string;
  author: { id: string; email: string };
}

export interface TaskCommentPage {
  items: TaskComment[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export const toTaskComment = (node: TaskCommentNode): TaskComment => ({
  id: node.id,
  taskId: node.taskId,
  body: node.body,
  createdAt: node.createdAt,
  author: { id: node.author.id, email: node.author.email },
});

export const toTaskCommentPage = (node: TaskCommentPageNode): TaskCommentPage => ({
  ...node,
  items: node.items.map(toTaskComment),
});

/** Trims only the edges, matching the API while retaining internal line breaks. */
export const normalizeCommentDraft = (draft: string) => draft.trim();

export function commentValidationError(draft: string): string | null {
  const body = normalizeCommentDraft(draft);
  if (!body) return 'Add a comment, not only spaces.';
  if (body.length > MAX_TASK_COMMENT_LENGTH) return 'Comments can be up to 10,000 characters.';
  return null;
}

export function formatCommentTimestamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function commentsLoadErrorMessage(error: unknown): string {
  if (error instanceof ConfigurationError) return error.message;
  if (error instanceof NetworkError || error instanceof ApiError) {
    return 'Couldn’t load comments. Check your connection and try again.';
  }
  return 'Couldn’t load comments. Try again.';
}

/** Known GraphQL refusals are definite; transport or unexpected failures may have saved the comment. */
export function taskCommentPostFailure(error: unknown):
  | { kind: 'unavailable' }
  | { kind: 'unauthorized'; message: string }
  | { kind: 'archived'; message: string }
  | { kind: 'invalid'; message: string }
  | { kind: 'expired'; message: string }
  | { kind: 'uncertain'; message: string }
  | { kind: 'failed'; message: string } {
  if (error instanceof GraphQLResponseError) {
    const find = (code: string) => error.errors.find((entry) => entry.extensions?.code === code)?.message;
    if (find('NOT_FOUND')) return { kind: 'unavailable' };
    if (find('AUTH_NOT_AUTHORIZED')) return { kind: 'unauthorized', message: 'Only Writers and Owners can post comments.' };
    if (find('PROJECT_ARCHIVED')) return { kind: 'archived', message: 'This project is archived. Comments are read only.' };
    const invalid = find('BAD_USER_INPUT');
    if (invalid) return { kind: 'invalid', message: invalid };
    if (find('AUTH_NOT_AUTHENTICATED')) return { kind: 'expired', message: 'Your session expired. Sign in again to post.' };
  }
  if (error instanceof NetworkError || error instanceof ApiError) {
    return { kind: 'uncertain', message: 'Sending could not be confirmed. Refresh comments before sending again to avoid a duplicate.' };
  }
  return { kind: 'uncertain', message: 'Sending could not be confirmed. Refresh comments before sending again to avoid a duplicate.' };
}
