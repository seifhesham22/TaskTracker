import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { ProjectSummary } from '../api/services/AuthService';
import {
  ActiveProjectStorage,
  useActiveProject,
} from '../context/activeProjectContextDef';
import type { CreateProjectInput } from '../domain/models';
import {
  defaultProjectAccessClassifier,
  type ProjectAccessState,
} from '../domain/projectAccess';
import { PROJECT_LIST_COPY } from '../domain/projectList';

export interface UseProjectsResult {
  readonly projects: readonly ProjectSummary[];
  readonly isLoading: boolean;
  readonly isRefreshing: boolean;
  readonly error: string | null;
  readonly refreshError: string | null;
  readonly accessState: ProjectAccessState;
  readonly reload: () => Promise<void>;
  readonly createProject: (input: CreateProjectInput) => Promise<ProjectSummary>;
}

export function useProjects(userId?: string): UseProjectsResult {
  const { activeProjectId, clearActiveProject } = useActiveProject();
  const [projects, setProjects] = useState<readonly ProjectSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [accessState, setAccessState] = useState<ProjectAccessState>('checking');

  const hasLoadedRef = useRef(false);
  const requestCounterRef = useRef(0);
  const isMountedRef = useRef(true);
  const activeContextRef = useRef({ activeProjectId, clearActiveProject });

  useEffect(() => {
    activeContextRef.current = { activeProjectId, clearActiveProject };
  }, [activeProjectId, clearActiveProject]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const fetchAuthorizedProjects = useCallback(async (requestId: number) => {
    try {
      let targetUserId = userId;
      if (!targetUserId) {
        const currentUser = await api.auth.me();
        targetUserId = currentUser?.id;
      }

      const userProjects = await api.auth.getProjects(targetUserId);

      if (!isMountedRef.current || requestId !== requestCounterRef.current) {
        return;
      }

      const savedId =
        activeContextRef.current.activeProjectId ?? ActiveProjectStorage.loadSavedProjectId();
      if (
        savedId &&
        !userProjects.some((p) => p.id.toLowerCase() === savedId.toLowerCase())
      ) {
        activeContextRef.current.clearActiveProject();
      }

      hasLoadedRef.current = true;
      setProjects(userProjects);
      setError(null);
      setRefreshError(null);
      setAccessState('permitted');
    } catch (err) {
      if (!isMountedRef.current || requestId !== requestCounterRef.current) {
        return;
      }

      const classified = defaultProjectAccessClassifier.classifyError(err, hasLoadedRef.current);
      if (classified === 'session_expired') {
        hasLoadedRef.current = false;
        setProjects([]);
        activeContextRef.current.clearActiveProject();
        setError(null);
        setRefreshError(null);
        setAccessState('session_expired');
      } else if (hasLoadedRef.current) {
        setRefreshError(PROJECT_LIST_COPY.refreshFailed);
        setAccessState('permitted');
      } else {
        setProjects([]);
        setError(PROJECT_LIST_COPY.initialLoadFailed);
        setAccessState('connection_error');
      }
    } finally {
      if (isMountedRef.current && requestId === requestCounterRef.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, [userId]);

  const reload = useCallback(async () => {
    const requestId = ++requestCounterRef.current;

    if (hasLoadedRef.current) {
      setIsRefreshing(true);
      setRefreshError(null);
    } else {
      setIsLoading(true);
      setError(null);
      setAccessState('checking');
    }

    await fetchAuthorizedProjects(requestId);
  }, [fetchAuthorizedProjects]);

  useEffect(() => {
    const requestId = ++requestCounterRef.current;
    void fetchAuthorizedProjects(requestId);
  }, [fetchAuthorizedProjects]);

  const createProject = useCallback(async (input: CreateProjectInput): Promise<ProjectSummary> => {
    const newProject = await api.project.createProject(input);
    hasLoadedRef.current = true;
    setProjects((prev) => [newProject, ...prev]);
    setError(null);
    setRefreshError(null);
    setAccessState('permitted');
    return newProject;
  }, []);

  return {
    projects,
    isLoading,
    isRefreshing,
    error,
    refreshError,
    accessState,
    reload,
    createProject,
  };
}
