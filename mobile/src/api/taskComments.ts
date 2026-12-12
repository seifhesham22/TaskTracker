import { graphqlRequest } from './graphql';

const TASK_COMMENT_FIELDS = `
  id
  taskId
  body
  createdAt
  author {
    id
    email
  }
`;

/** Reads one stable, oldest-first page of a task's discussion. All project members can read it. */
export const TASK_COMMENTS_QUERY = `
  query TaskComments($taskId: UUID!, $page: Int!, $pageSize: Int!) {
    taskComments(taskId: $taskId, page: $page, pageSize: $pageSize) {
      items {
        ${TASK_COMMENT_FIELDS}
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

/** Posts only the task ID and text; identity and timestamp come from the backend. */
export const ADD_TASK_COMMENT_MUTATION = `
  mutation AddTaskComment($input: AddTaskCommentInput!) {
    addTaskComment(input: $input) {
      ${TASK_COMMENT_FIELDS}
    }
  }
`;

export interface TaskCommentNode {
  id: string;
  taskId: string;
  body: string;
  createdAt: string;
  author: { id: string; email: string };
}

export interface TaskCommentPageNode {
  items: TaskCommentNode[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export async function taskCommentsRequest(taskId: string, page: number, pageSize: number): Promise<TaskCommentPageNode> {
  const data = await graphqlRequest<{ taskComments: TaskCommentPageNode }>(TASK_COMMENTS_QUERY, { taskId, page, pageSize });
  return data.taskComments;
}

export async function addTaskCommentRequest(taskId: string, body: string): Promise<TaskCommentNode> {
  const data = await graphqlRequest<{ addTaskComment: TaskCommentNode }>(ADD_TASK_COMMENT_MUTATION, {
    input: { taskId, body },
  });
  return data.addTaskComment;
}
