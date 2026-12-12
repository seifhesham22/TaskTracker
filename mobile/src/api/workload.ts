import type { ColumnCategory, TaskPriority } from '../domain/models';
import { graphqlRequest } from './graphql';

/**
 * The backend's owner-only workload operations. The backend decides which tasks are open, counts
 * a task once per assignee, and returns the authoritative per-member warning flag.
 */
const WORKLOAD_TASK_FIELDS = `
  id
  readableId
  title
  status
  priority
  boardId
  column {
    name
  }
`;

const PROJECT_WORKLOAD_FIELDS = `
  averageOpenTasks
  workloadThreshold
  members {
    userId
    userName
    role
    openTaskCount
    isOverloaded
    openTasks {
      ${WORKLOAD_TASK_FIELDS}
    }
  }
  unassigned {
    ${WORKLOAD_TASK_FIELDS}
  }
`;

export const WORKLOAD_QUERY = `
  query ProjectWorkload($projectId: UUID!) {
    workload(projectId: $projectId) {
      ${PROJECT_WORKLOAD_FIELDS}
    }
  }
`;

export const SET_WORKLOAD_THRESHOLD_MUTATION = `
  mutation SetWorkloadThreshold($input: SetWorkloadThresholdInput!) {
    setWorkloadThreshold(input: $input) {
      ${PROJECT_WORKLOAD_FIELDS}
    }
  }
`;

export interface WorkloadTaskNode {
  id: string;
  readableId: string;
  title: string;
  status: ColumnCategory;
  priority: TaskPriority | null;
  boardId: string;
  column: { name: string };
}

export interface MemberWorkloadNode {
  userId: string;
  userName: string;
  role: string;
  openTaskCount: number;
  isOverloaded: boolean;
  openTasks: WorkloadTaskNode[];
}

export interface ProjectWorkloadNode {
  averageOpenTasks: number;
  workloadThreshold: number;
  members: MemberWorkloadNode[];
  unassigned: WorkloadTaskNode[];
}

export async function workloadRequest(projectId: string): Promise<ProjectWorkloadNode> {
  const data = await graphqlRequest<{ workload: ProjectWorkloadNode }>(WORKLOAD_QUERY, { projectId });
  return data.workload;
}

/** Saves the project-level threshold and returns the backend's recalculated warning states. */
export async function setWorkloadThresholdRequest(projectId: string, threshold: number): Promise<ProjectWorkloadNode> {
  const data = await graphqlRequest<{ setWorkloadThreshold: ProjectWorkloadNode }>(SET_WORKLOAD_THRESHOLD_MUTATION, {
    input: { projectId, threshold },
  });
  return data.setWorkloadThreshold;
}
