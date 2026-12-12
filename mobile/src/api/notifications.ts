import { graphqlRequest } from './graphql';

/** The authenticated member's own notification inbox; no user ID is accepted by the API. */
export const NOTIFICATIONS_QUERY = `
  query Notifications($page: Int!, $pageSize: Int!) {
    notifications(page: $page, pageSize: $pageSize) {
      items {
        id
        type
        createdAt
        actor {
          id
          email
        }
        task {
          id
          readableId
          title
          projectId
          projectName
          boardId
        }
        dateChanges {
          field
          oldDate
          newDate
        }
      }
      totalCount
      page
      pageSize
      totalPages
      hasNextPage
      hasPreviousPage
    }
  }
`;

export type NotificationType =
  | 'TASK_ASSIGNED'
  | 'TASK_UNASSIGNED'
  | 'BLOCKING_TASK_DONE'
  | 'BLOCKING_TASK_REOPENED'
  | 'TASK_DATES_CHANGED'
  | (string & {});

export interface NotificationDateChangeNode {
  field: 'START_DATE' | 'DUE_DATE';
  oldDate: string | null;
  newDate: string | null;
}

export interface NotificationNode {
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
  dateChanges: NotificationDateChangeNode[];
}

export interface NotificationPageNode {
  items: NotificationNode[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export async function notificationsRequest(page: number, pageSize: number): Promise<NotificationPageNode> {
  const data = await graphqlRequest<{ notifications: NotificationPageNode }>(NOTIFICATIONS_QUERY, { page, pageSize });
  return data.notifications;
}
