import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { GANTT_TIMELINE_COPY } from '../domain/ganttTimeline';
import type { ProjectScheduleData } from '../domain/models';
import {
  defaultProjectAccessClassifier,
  type ProjectAccessState,
} from '../domain/projectAccess';

export interface UseProjectScheduleOptions {
  readonly projectId?: string | null;
  readonly initialRefreshedBanner?: boolean;
}

export interface UseProjectScheduleReturn {
  readonly data: ProjectScheduleData | null;
  readonly isLoading: boolean;
  readonly isRefreshing: boolean;
  readonly error: string | null;
  readonly accessState: ProjectAccessState;
  readonly refreshedBanner: boolean;
  readonly reload: (showRefreshBanner?: boolean) => void;
  readonly dismissRefreshedBanner: () => void;
}

interface ScheduleSnapshot {
  readonly projectId: string;
  readonly data: ProjectScheduleData;
}

export function useProjectSchedule({
  projectId,
  initialRefreshedBanner = false,
}: UseProjectScheduleOptions): UseProjectScheduleReturn {
  const [snapshot, setSnapshot] = useState<ScheduleSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [errorState, setErrorState] = useState<{
    readonly projectId: string;
    readonly message: string;
  } | null>(null);
  const [accessStateRecord, setAccessStateRecord] = useState<{
    readonly projectId: string;
    readonly state: ProjectAccessState;
  } | null>(null);
  const [refreshedBannerProjectId, setRefreshedBannerProjectId] = useState<
    string | null
  >(null);
  const [reloadTrigger, setReloadTrigger] = useState(0);

  const snapshotRef = useRef<ScheduleSnapshot | null>(null);
  const pendingRefreshedRef = useRef(initialRefreshedBanner);

  const reload = useCallback((showRefreshBanner = true) => {
    pendingRefreshedRef.current = showRefreshBanner;
    setReloadTrigger((prev) => prev + 1);
  }, []);

  const dismissRefreshedBanner = useCallback(() => {
    setRefreshedBannerProjectId(null);
  }, []);

  useEffect(() => {
    let isCancelled = false;

    if (!projectId) {
      snapshotRef.current = null;
      return;
    }

    const fetchSchedule = async () => {
      const hasExistingData =
        snapshotRef.current !== null &&
        snapshotRef.current.projectId === projectId;

      if (hasExistingData) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setErrorState(null);
      setAccessStateRecord({ projectId, state: 'permitted' });

      try {
        const result = await api.board.getSchedule(projectId);
        if (!isCancelled) {
          const nextSnapshot = { projectId, data: result };
          snapshotRef.current = nextSnapshot;
          setSnapshot(nextSnapshot);
          setErrorState(null);
          setAccessStateRecord({ projectId, state: 'permitted' });
          if (pendingRefreshedRef.current) {
            setRefreshedBannerProjectId(projectId);
            pendingRefreshedRef.current = false;
          }
        }
      } catch (err: unknown) {
        if (!isCancelled) {
          pendingRefreshedRef.current = false;
          const classified = defaultProjectAccessClassifier.classifyError(
            err,
            hasExistingData
          );

          if (
            classified === 'unavailable' ||
            classified === 'revoked' ||
            classified === 'session_expired'
          ) {
            snapshotRef.current = null;
            setSnapshot(null);
            setErrorState(null);
            setAccessStateRecord({ projectId, state: classified });
          } else {
            // Transient or connection error: preserve existing cached schedule if any
            setErrorState({
              projectId,
              message: GANTT_TIMELINE_COPY.loadFailed,
            });
          }
        }
      } finally {
        if (!isCancelled) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    };

    void fetchSchedule();

    return () => {
      isCancelled = true;
    };
  }, [projectId, reloadTrigger]);

  const data = projectId && snapshot?.projectId === projectId ? snapshot.data : null;
  const error =
    projectId && errorState?.projectId === projectId ? errorState.message : null;
  const accessState =
    projectId && accessStateRecord?.projectId === projectId
      ? accessStateRecord.state
      : 'permitted';
  const refreshedBanner = Boolean(
    projectId && refreshedBannerProjectId === projectId
  );

  return {
    data,
    isLoading: Boolean(projectId) && (isLoading || (data === null && error === null && accessState === 'permitted')),
    isRefreshing,
    error,
    accessState,
    refreshedBanner,
    reload,
    dismissRefreshedBanner,
  };
}
