import { useCallback, useEffect, useState } from 'react';
import type {
  CreateSprintResult,
  StartSprintResult,
  CloseSprintResult,
} from '../api/services/SprintService';
import type { SprintSummary } from '../domain/sprint';

export interface UseProjectSprintsState {
  isLoading: boolean;
  error: string | null;
  sprints: readonly CreateSprintResult[];
  boardsWithSprints: ReadonlyArray<{ boardId: string; name: string; sprints?: readonly CreateSprintResult[] }>;
  refresh: () => Promise<void>;
}

/**
 * Hook for loading and managing sprints in a project.
 */
export function useProjectSprints(boardsWithSprints?: ReadonlyArray<{ boardId: string; name: string; sprints?: readonly CreateSprintResult[] }>): UseProjectSprintsState {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sprints] = useState<readonly CreateSprintResult[]>([]);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      // For now, return empty array - this will be populated when API is connected
      console.log('Refreshing sprint list...');
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to load sprints';
      setError(errorMessage);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const boardIdsKey = boardsWithSprints?.map((b) => b.boardId).join(',') ?? '';

  // Refresh when dependency changes
  useEffect(() => {
    const loadSprints = async () => {
      await refresh();
    };
    void loadSprints();
  }, [boardIdsKey, refresh]);

  return {
    isLoading,
    error,
    sprints,
    boardsWithSprints: boardsWithSprints || [],
    refresh,
  };
}

/**
 * Transforms CreateSprintResult to SprintSummary for display purposes.
 */
export function createSprintSummary(result: CreateSprintResult | StartSprintResult | CloseSprintResult): SprintSummary {
  return {
    id: result.id,
    boardId: result.boardId,
    projectId: result.projectId || '',
    name: result.name,
    durationDays: result.durationDays,
    startDate: result.startDate || null,
    endDate: result.endDate || null,
    status: result.status,
    closedAt: 'closedAt' in result ? result.closedAt || null : null,
    tasksCount: 0, // Will be populated when we have task relationships
    totalStoryPoints: 0, // Will be populated when we have task story points
  };
}
