import { accessProblemOf } from './access';

/**
 * US-6: the member project list's wording, from the designer's “Your projects” handoff. The list
 * is the backend's `projects`: only the signed-in user's own, in the backend's order.
 */
export const PROJECTS_SUBTITLE = 'Projects you belong to';
export const LOADING_PROJECTS = 'Loading your projects…';
export const NO_PROJECTS = 'No projects yet. Ask a project Owner to add you, or create a project.';
export const PROJECTS_REFRESH_FAILED = 'Couldn’t refresh. Showing your last loaded projects.';
/** The project workspace, once the backend has confirmed membership. */
export const PROJECT_OPENED = 'Project opened';
export const BACKLOG_DETAIL = 'Work not yet assigned to a sprint';
export const PROJECTS_LOAD_NETWORK = 'Couldn’t load your projects. Check your connection and try again.';
export const PROJECTS_LOAD_SERVER = 'Couldn’t load your projects. Something went wrong on the server. Try again in a moment.';

/**
 * Why the first read of the list failed, in the design's words. Only a lost connection says
 * “check your connection”; the app's own setup problem says what it is. Never a refusal: the
 * backend answers `projects` for any signed-in user, with an empty list if they're in none.
 */
export function projectsLoadMessage(error: unknown): string {
  const problem = accessProblemOf(error);
  if (problem === 'network') return PROJECTS_LOAD_NETWORK;
  if (problem === 'configuration' && error instanceof Error && error.message) return error.message;
  return PROJECTS_LOAD_SERVER;
}
