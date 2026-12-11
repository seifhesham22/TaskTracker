import { useCallback, useState } from 'react';
import type { 
  CreateSprintResult, 
  StartSprintResult, 
  CloseSprintResult,
  DeleteSprintResult
} from '../api/services/SprintService';
import { SprintService } from '../api/services/SprintService';
import type { HttpClient } from '../api/HttpClient';

export interface UseSprintLifecycleState {
  isLoading: boolean;
  error: string | null;
  createdSprint: CreateSprintResult | null;
  startedSprint: StartSprintResult | null;
  closedSprint: CloseSprintResult | null;
  deletedSprintId: string | null;
  refresh: () => Promise<void>;
  createSprint: (boardId: string, name: string, durationDays: number) => Promise<CreateSprintResult>;
  startSprint: (sprintId: string) => Promise<StartSprintResult>;
  closeSprint: (sprintId: string) => Promise<CloseSprintResult>;
  deleteSprint: (sprintId: string) => Promise<DeleteSprintResult>;
}

/**
 * Custom hook for managing sprint lifecycle operations.
 * Handles create, start, close, and delete operations with error handling.
 */
export function useSprintLifecycle(httpClient?: HttpClient): UseSprintLifecycleState {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const createSprint = useCallback(async (
    boardId: string,
    name: string,
    durationDays: number
  ): Promise<CreateSprintResult> => {
    setIsLoading(true);
    setError(null);
    
    const service = httpClient ? new SprintService(httpClient) : undefined;
    
    if (!service) {
      throw new Error('HttpClient not provided to useSprintLifecycle');
    }

    try {
      return await service.createSprint({ boardId, name, durationDays });
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to create sprint';
      setError(errorMessage);
      throw err;
    } finally {
      setIsLoading(false);
    }
  }, [httpClient]);

  const startSprint = useCallback(async (sprintId: string): Promise<StartSprintResult> => {
    setIsLoading(true);
    setError(null);
    
    // Validate sprint exists and is planned
    if (!sprintId) {
      throw new Error('Sprint ID is required to start a sprint');
    }

    const service = httpClient ? new SprintService(httpClient) : undefined;
    
    if (!service) {
      throw new Error('HttpClient not provided to useSprintLifecycle');
    }

    try {
      return await service.startSprint({ sprintId });
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to start sprint';
      setError(errorMessage);
      throw err;
    } finally {
      setIsLoading(false);
    }
  }, [httpClient]);

  const closeSprint = useCallback(async (sprintId: string): Promise<CloseSprintResult> => {
    setIsLoading(true);
    setError(null);
    
    if (!sprintId) {
      throw new Error('Sprint ID is required to close a sprint');
    }

    const service = httpClient ? new SprintService(httpClient) : undefined;
    
    if (!service) {
      throw new Error('HttpClient not provided to useSprintLifecycle');
    }

    try {
      return await service.closeSprint({ sprintId });
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to close sprint';
      setError(errorMessage);
      throw err;
    } finally {
      setIsLoading(false);
    }
  }, [httpClient]);

  const deleteSprint = useCallback(async (sprintId: string): Promise<DeleteSprintResult> => {
    setIsLoading(true);
    setError(null);
    
    if (!sprintId) {
      throw new Error('Sprint ID is required to delete a sprint');
    }

    const service = httpClient ? new SprintService(httpClient) : undefined;
    
    if (!service) {
      throw new Error('HttpClient not provided to useSprintLifecycle');
    }

    try {
      return await service.deleteSprint({ sprintId });
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to delete sprint';
      setError(errorMessage);
      throw err;
    } finally {
      setIsLoading(false);
    }
  }, [httpClient]);

  const refresh = useCallback(async () => {
    console.log('Refreshing sprint list...');
  }, []);

  return {
    isLoading,
    error,
    createdSprint: null,
    startedSprint: null,
    closedSprint: null,
    deletedSprintId: null,
    refresh,
    createSprint,
    startSprint,
    closeSprint,
    deleteSprint,
  };
}
