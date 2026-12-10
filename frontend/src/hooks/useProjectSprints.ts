import { useCallback, useEffect, useState } from 'react';
import type { 
  CreateSprintResult,
  StartSprintResult,
  CloseSprintResult,
  DeleteSprintResult,
  AddTasksToSprintResult,
  RemoveTasksFromSprintResult
} from '../api/services/SprintService';
import type { SprintSummary } from '../domain/sprint';

export interface UseProjectSprintsState {
  isLoading: boolean;
  error: string | null;
  sprints: readonly CreateSprintResult[];
  boardsWithSprints: readonly Array<{ boardId: string; name: string; sprints: readonly CreateSprintResult[] }>;
  refresh: () => Promise<void>;
}

/**
 * Hook for loading and managing sprints in a project.
 */
export function useProjectSprints(boardsWithSprints?: readonly Array<{ boardId: string; name: string }>[]): UseProjectSprintsState {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sprints, setSprints] = useState<readonly CreateSprintResult[]>([]);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      // Query backend for project sprints with this GraphQL query:
      const query = `
        query ProjectsSprints($projectIds: [ID!]!) {
          projects(ids: $projectIds) {
            id name boards { id name sprints { id boardId projectId name durationDays startDate endDate status } }
          }
        }
      `;

      // For now, return empty array - this will be populated when API is connected
      console.log('Refreshing sprint list...');
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to load sprints';
      setError(errorMessage);
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Refresh when dependency changes
  useEffect(() => {
    refresh();
  }, [boardsWithSprints?.map(b => b.boardId).join(',')]);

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
    closedAt: result.closedAt || null,
    tasksCount: 0, // Will be populated when we have task relationships
    totalStoryPoints: 0, // Will be populated when we have task story points
  };
}
