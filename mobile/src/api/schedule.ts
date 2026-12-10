import type { ColumnCategory } from '../domain/models';
import { graphqlRequest } from './graphql';

/**
 * US-21: the backend's `schedule` query (GetScheduleHandler, docs/api/queries/schedule.md). One
 * answer has every task of the project on all its boards, with the dates as saved (both, one or
 * none), open and closed tasks and subtasks, in backlog order, and every dependency between them
 * once: `blockingTaskId` must be done before `blockedTaskId`. Any member may read it; anyone else
 * gets NOT_FOUND, as for a project that doesn't exist.
 */
export const SCHEDULE_QUERY = `
  query GetSchedule($projectId: UUID!) {
    schedule(projectId: $projectId) {
      projectId
      tasks {
        id
        readableId
        title
        status
        startDate
        dueDate
        boardId
        parentTaskId
        assignees {
          id
          userName
        }
      }
      dependencies {
        blockingTaskId
        blockedTaskId
      }
    }
  }
`;

export interface ScheduleTaskNode {
  id: string;
  readableId: string;
  title: string;
  status: ColumnCategory;
  /** Midnight UTC of the saved day, e.g. "2026-12-05T00:00:00Z", or null. */
  startDate: string | null;
  dueDate: string | null;
  boardId: string;
  parentTaskId: string | null;
  assignees: { id: string; userName: string }[];
}

export interface ScheduleDependencyNode {
  blockingTaskId: string;
  blockedTaskId: string;
}

export interface ProjectScheduleNode {
  projectId: string;
  tasks: ScheduleTaskNode[];
  dependencies: ScheduleDependencyNode[];
}

export async function scheduleRequest(projectId: string): Promise<ProjectScheduleNode> {
  const data = await graphqlRequest<{ schedule: ProjectScheduleNode }>(SCHEDULE_QUERY, { projectId });
  return data.schedule;
}
