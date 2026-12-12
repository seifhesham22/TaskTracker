import { graphqlRequest } from './graphql';

/** Reads the immutable history for one authenticated member of the task's project. */
export const TASK_HISTORY_QUERY = `
  query GetTaskHistory($taskId: UUID!, $page: Int!, $pageSize: Int!) {
    taskHistory(taskId: $taskId, page: $page, pageSize: $pageSize) {
      totalCount
      totalPages
      page
      pageSize
      hasNextPage
      hasPreviousPage
      items {
        id
        createdAt
        actor {
          id
          email
        }
        changes {
          field
          oldValue
          newValue
          assignee {
            id
            email
          }
        }
      }
    }
  }
`;

export type TaskHistoryField =
  | 'TITLE'
  | 'DESCRIPTION'
  | 'PRIORITY'
  | 'STATUS'
  | 'START_DATE'
  | 'DUE_DATE'
  | 'STORY_POINTS'
  | 'ASSIGNEE_ADDED'
  | 'ASSIGNEE_REMOVED'
  | (string & {});

export interface TaskHistoryChangeNode {
  field: TaskHistoryField;
  oldValue: string | null;
  newValue: string | null;
  assignee: { id: string; email: string } | null;
}

export interface TaskHistoryEntryNode {
  id: string;
  createdAt: string;
  actor: { id: string; email: string } | null;
  changes: TaskHistoryChangeNode[];
}

export interface TaskHistoryPageNode {
  items: TaskHistoryEntryNode[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export async function taskHistoryRequest(taskId: string, page: number, pageSize: number): Promise<TaskHistoryPageNode> {
  const data = await graphqlRequest<{ taskHistory: TaskHistoryPageNode }>(TASK_HISTORY_QUERY, { taskId, page, pageSize });
  return data.taskHistory;
}
