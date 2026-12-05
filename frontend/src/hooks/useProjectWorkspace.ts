import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { ProjectSummary } from '../api/services/AuthService';
import { useActiveProject } from '../context/activeProjectContextDef';
import {
  defaultProjectAccessClassifier,
  type ProjectAccessState,
} from '../domain/projectAccess';

export interface UseProjectWorkspaceResult {
  readonly project: ProjectSummary | null;
  readonly accessState: ProjectAccessState;
  readonly reload: () => Promise<void>;
}

export function useProjectWorkspace(
  projectId?: string,
  userId?: string
): UseProjectWorkspaceResult {
  const { activeProjectId, setActiveProject, clearActiveProject } = useActiveProject();
  const [project, setProject] = useState<ProjectSummary | null>(null);
  const [accessState, setAccessState] = useState<ProjectAccessState>('checking');
  const [loadedProjectId, setLoadedProjectId] = useState<string | undefined>(undefined);

  const requestCounterRef = useRef(0);
  const isMountedRef = useRef(true);
  const wasPermittedRef = useRef(false);
  const activeActionsRef = useRef({
    activeProjectId,
    setActiveProject,
    clearActiveProject,
  });

  useEffect(() => {
    activeActionsRef.current = {
      activeProjectId,
      setActiveProject,
      clearActiveProject,
    };
  }, [activeProjectId, setActiveProject, clearActiveProject]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const performVerification = useCallback(
    async (requestId: number) => {
      if (!projectId) {
        await Promise.resolve();
        if (isMountedRef.current && requestId === requestCounterRef.current) {
          setLoadedProjectId(undefined);
          setProject(null);
          setAccessState('unavailable');
        }
        return;
      }

      try {
        let targetUserId = userId;
        if (!targetUserId) {
          const currentUser = await api.auth.me();
          targetUserId = currentUser?.id;
        }

        const permittedProjects = await api.auth.getProjects(targetUserId);

        if (!isMountedRef.current || requestId !== requestCounterRef.current) {
          return;
        }

        const matchedProject = permittedProjects.find(
          (p) => p.id.toLowerCase() === projectId.toLowerCase()
        );

        if (!matchedProject) {
          setLoadedProjectId(projectId);
          setProject(null);
          const { activeProjectId: savedId, clearActiveProject: clearActive } =
            activeActionsRef.current;
          if (savedId && savedId.toLowerCase() === projectId.toLowerCase()) {
            clearActive();
          }
          setAccessState(wasPermittedRef.current ? 'revoked' : 'unavailable');
          return;
        }

        wasPermittedRef.current = true;
        setLoadedProjectId(projectId);
        setProject(matchedProject);
        setAccessState('permitted');

        const firstBoardId =
          matchedProject.boards && matchedProject.boards.length > 0
            ? matchedProject.boards[0].id
            : null;
        activeActionsRef.current.setActiveProject(
          matchedProject.id,
          firstBoardId,
          matchedProject.name
        );
      } catch (err) {
        if (!isMountedRef.current || requestId !== requestCounterRef.current) {
          return;
        }

        const classified = defaultProjectAccessClassifier.classifyError(
          err,
          wasPermittedRef.current
        );
        setLoadedProjectId(projectId);
        setProject(null);
        if (classified === 'session_expired') {
          activeActionsRef.current.clearActiveProject();
        } else if (classified === 'revoked' || classified === 'unavailable') {
          const { activeProjectId: savedId, clearActiveProject: clearActive } =
            activeActionsRef.current;
          if (savedId && savedId.toLowerCase() === projectId.toLowerCase()) {
            clearActive();
          }
        }
        setAccessState(classified);
      }
    },
    [projectId, userId]
  );

  const reload = useCallback(async () => {
    const requestId = ++requestCounterRef.current;
    setProject(null);
    setAccessState('checking');
    await performVerification(requestId);
  }, [performVerification]);

  useEffect(() => {
    wasPermittedRef.current = false;
    const requestId = ++requestCounterRef.current;
    void performVerification(requestId);
  }, [performVerification]);

  const effectiveProject =
    loadedProjectId && projectId && loadedProjectId.toLowerCase() === projectId.toLowerCase()
      ? project
      : null;
  const effectiveAccessState =
    !projectId
      ? 'unavailable'
      : loadedProjectId && loadedProjectId.toLowerCase() === projectId.toLowerCase()
        ? accessState
        : 'checking';

  return {
    project: effectiveProject,
    accessState: effectiveAccessState,
    reload,
  };
}
