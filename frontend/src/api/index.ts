/**
 * API layer composition root: the single entry point pages use to talk to the backend.
 * Add new services here (e.g. tasks, auth) so they share one configured HttpClient.
 */
import { defaultTokenStorage } from '../auth/TokenStorage';
import { appConfig } from '../config/AppConfig';
import { FetchHttpClient } from './HttpClient';
import { AuthService } from './services/AuthService';
import { BacklogService } from './services/BacklogService';
import { BoardService } from './services/BoardService';
import { ProjectMemberService } from './services/ProjectMemberService';
import { ProjectService } from './services/ProjectService';
import * as NotificationServiceTypes from './services/NotificationService';
import { SystemService } from './services/SystemService';
import { WorkloadService } from './services/WorkloadService';
import * as SprintServiceTypes from './services/SprintService';
import { ProjectSummaryService } from './services/ProjectSummaryService';

const httpClient = new FetchHttpClient(
  appConfig.apiBaseUrl,
  undefined,
  () => defaultTokenStorage.getToken(),
);

export const api = {
  system: new SystemService(httpClient),
  board: new BoardService(httpClient),
  backlog: new BacklogService(httpClient),
  auth: new AuthService(httpClient),
  project: new ProjectService(httpClient),
  projectMember: new ProjectMemberService(httpClient),
  workload: new WorkloadService(httpClient),
  sprint: new SprintServiceTypes.SprintService(httpClient),
  projectSummary: new ProjectSummaryService(httpClient),
  notification: new NotificationServiceTypes.NotificationService(httpClient),
} as const;

export type Api = typeof api;

// Re-export types from services that need them for components
export * from './services/NotificationService';

export {
  ApiConfigurationError,
  ApiError,
  BlockedTaskStartApiError,
  IncompleteSubtasksApiError,
} from './errors';
export type { IncompleteSubtaskDto, TaskBlockerDto } from './errors';
export type { HttpClient, RequestOptions } from './HttpClient';
export type { ApiStatus } from './services/SystemService';
export { BoardService } from './services/BoardService';
export { BacklogService } from './services/BacklogService';
export { ProjectService } from './services/ProjectService';
export { ProjectMemberService } from './services/ProjectMemberService';
export { WorkloadService, type SetWorkloadThresholdInput, type SetWorkloadThresholdResponse } from './services/WorkloadService';
export { AuthService, AuthError } from './services/AuthService';
export type {
  RegisterInput,
  RegisterResult,
  AuthUser,
  LoginInput,
  LoginResult,
  ProjectSummary,
} from './services/AuthService';
export * from './services/SprintService';
export * from './services/ProjectSummaryService';

// Export notification types for NotificationCard component
export type {
  NotificationType,
  DateChanges,
  SavedTask,
  NotificationEvent,
} from './types';

// Export task history types
export type {
  TaskHistoryField,
  TaskHistoryEntry,
  TaskFieldChange,
  TaskHistoryPage,
  User,
} from './types';
