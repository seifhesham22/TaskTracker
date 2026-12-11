import { GraphQLResponseError, NetworkError, graphqlRequest } from './graphql';

export type SprintStatus = 'PLANNED' | 'ACTIVE' | 'CLOSED';

export interface SprintTask {
  id: string;
  readableId: string;
  title: string;
  status: string;
  storyPoints: number | null;
  sprintId: string | null;
  column: { category: string };
}

export interface SprintResultTask {
  id: string;
  readableId: string;
  title: string;
  status: string;
  sprintId?: string | null;
}

export interface Sprint {
  id: string;
  projectId: string;
  boardId: string;
  name: string;
  durationDays: number;
  startDate: string | null;
  endDate: string | null;
  status: SprintStatus;
  closedAt: string | null;
  totalStoryPoints: number;
  tasks: SprintTask[];
  finishedTasks: SprintResultTask[];
  unfinishedTasks: SprintResultTask[];
}

export type SprintPlanningResult = Pick<Sprint, 'id' | 'totalStoryPoints' | 'tasks'>;

export interface SprintWorkspace {
  board: { id: string; projectId: string; name: string; sprints: Sprint[] };
  project: { id: string; name: string; role: string; isArchived: boolean; boards: { id: string }[] };
}

const SPRINT_FIELDS = `
  id
  projectId
  boardId
  name
  durationDays
  startDate
  endDate
  status
  closedAt
  totalStoryPoints
  tasks {
    id
    readableId
    title
    status
    storyPoints
    sprintId
    column { category }
  }
  finishedTasks { id readableId title status }
  unfinishedTasks { id readableId title status sprintId }
`;

const PROJECT_LOOKUP_FIELDS = `
  id
  name
  role
  isArchived
  boards { id }
`;

/** Reads only the selected board's sprints and the current member's role/archive state. */
export async function sprintWorkspaceRequest(boardId: string): Promise<SprintWorkspace> {
  const query = `
    query SprintWorkspace($boardId: UUID!) {
      board(id: $boardId) {
        id
        projectId
        name
        sprints { ${SPRINT_FIELDS} }
      }
      activeProjects: projects { ${PROJECT_LOOKUP_FIELDS} }
      archivedProjects: projects(archived: true) { ${PROJECT_LOOKUP_FIELDS} }
    }
  `;
  const data = await graphqlRequest<{
    board: SprintWorkspace['board'];
    activeProjects: SprintWorkspace['project'][];
    archivedProjects: SprintWorkspace['project'][];
  }>(query, { boardId });
  const project = [...data.activeProjects, ...data.archivedProjects].find(
    (candidate) => candidate.id === data.board.projectId && candidate.boards.some((board) => board.id === boardId),
  );
  if (!project) throw new Error('This project or board is no longer available.');
  return { board: data.board, project };
}

export async function createSprintRequest(input: {
  boardId: string;
  name: string;
  durationDays: number;
}): Promise<Pick<Sprint, 'id' | 'name' | 'status' | 'startDate' | 'endDate'>> {
  const data = await graphqlRequest<{
    createSprint: Pick<Sprint, 'id' | 'name' | 'status' | 'startDate' | 'endDate'>;
  }>(
    `mutation CreateSprint($input: CreateSprintInput!) {
      createSprint(input: $input) { id name status startDate endDate }
    }`,
    { input },
  );
  return data.createSprint;
}

export async function addTasksToSprintRequest(sprintId: string, taskIds: string[]): Promise<SprintPlanningResult> {
  const data = await graphqlRequest<{ addTasksToSprint: SprintPlanningResult }>(
    `mutation AddTasksToSprint($input: AddTasksToSprintInput!) {
      addTasksToSprint(input: $input) {
        id
        totalStoryPoints
        tasks { id readableId title status storyPoints sprintId column { category } }
      }
    }`,
    { input: { sprintId, taskIds } },
  );
  return data.addTasksToSprint;
}

export async function removeTasksFromSprintRequest(sprintId: string, taskIds: string[]): Promise<SprintPlanningResult> {
  const data = await graphqlRequest<{ removeTasksFromSprint: SprintPlanningResult }>(
    `mutation RemoveTasksFromSprint($input: RemoveTasksFromSprintInput!) {
      removeTasksFromSprint(input: $input) {
        id
        totalStoryPoints
        tasks { id readableId title status storyPoints sprintId column { category } }
      }
    }`,
    { input: { sprintId, taskIds } },
  );
  return data.removeTasksFromSprint;
}

export async function startSprintRequest(sprintId: string): Promise<Pick<Sprint, 'id' | 'name' | 'status' | 'startDate' | 'endDate'>> {
  const data = await graphqlRequest<{
    startSprint: Pick<Sprint, 'id' | 'name' | 'status' | 'startDate' | 'endDate'>;
  }>(
    `mutation StartSprint($input: StartSprintInput!) {
      startSprint(input: $input) { id name status startDate endDate }
    }`,
    { input: { sprintId } },
  );
  return data.startSprint;
}

export async function closeSprintRequest(sprintId: string): Promise<{
  id: string;
  name: string;
  status: SprintStatus;
  closedAt: string;
  finishedTasks: SprintResultTask[];
  unfinishedTasks: SprintResultTask[];
}> {
  const data = await graphqlRequest<{
    closeSprint: {
      id: string;
      name: string;
      status: SprintStatus;
      closedAt: string;
      finishedTasks: SprintResultTask[];
      unfinishedTasks: SprintResultTask[];
    };
  }>(
    `mutation CloseSprint($input: CloseSprintInput!) {
      closeSprint(input: $input) {
        id name status closedAt
        finishedTasks { id readableId title status }
        unfinishedTasks { id readableId title status sprintId }
      }
    }`,
    { input: { sprintId } },
  );
  return data.closeSprint;
}

export async function deleteSprintRequest(sprintId: string): Promise<{
  deletedSprintId: string;
  tasksMovedToBacklog: { id: string; readableId: string; title: string; sprintId: string | null }[];
}> {
  const data = await graphqlRequest<{
    deleteSprint: {
      deletedSprintId: string;
      tasksMovedToBacklog: { id: string; readableId: string; title: string; sprintId: string | null }[];
    };
  }>(
    `mutation DeleteSprint($input: DeleteSprintInput!) {
      deleteSprint(input: $input) {
        deletedSprintId
        tasksMovedToBacklog { id readableId title sprintId }
      }
    }`,
    { input: { sprintId } },
  );
  return data.deleteSprint;
}

export function sprintErrorMessage(error: unknown): string {
  if (error instanceof GraphQLResponseError) {
    const codes = new Set(error.errors.map((entry) => entry.extensions?.code));
    if (codes.has('AUTH_NOT_AUTHENTICATED')) return 'Your session expired. Sign in again to continue.';
    if (codes.has('AUTH_NOT_AUTHORIZED')) return 'You no longer have permission to change this sprint.';
    if (codes.has('PROJECT_ARCHIVED')) return 'This project is archived. Restore it to make changes.';
    if (codes.has('NOT_FOUND')) return 'This sprint or board is no longer available.';
    const validation = error.errors.find((entry) => entry.extensions?.code === 'BAD_USER_INPUT');
    if (validation?.message) return validation.message;
    return 'The server couldn’t complete that sprint change. Try again.';
  }
  if (error instanceof NetworkError) return 'Couldn’t reach the server. Check your connection and try again.';
  return error instanceof Error ? error.message : 'Couldn’t complete that sprint change. Try again.';
}
