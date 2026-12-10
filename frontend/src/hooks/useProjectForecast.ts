import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProjectForecast } from '../api/services/AuthService';

export function useProjectForecast(projectId: string | null): ProjectForecast | null {
  const [forecast, setForecast] = useState<ProjectForecast | null>(null);
  const isLoading = useRef(false);

  useEffect(() => {
    if (!projectId) return;

    async function loadForecast() {
      if (isLoading.current) return;
      isLoading.current = true;

      try {
        // Get schedule data which includes forecast from backend
        const scheduleData = await api.board.getSchedule(projectId);
        
        // Extract forecast or create a fallback
        let extractedForecast: ProjectForecast | null = null;

        if (scheduleData.data?.projects?.[0]?.forecast) {
          extractedForecast = scheduleData.data.projects[0].forecast;
        } else {
          // Create default incomplete forecast
          extractedForecast = {
            status: 'INCOMPLETE',
            plannedFinishDate: null,
            finishTask: null,
            remainingTaskCount: 0,
            incompleteReason: 'Backend forecast endpoint not available yet',
            warnings: [],
            missingDueDateCount: 1,
            missingDueDateTasks: [],
            overdueCount: 0,
            overdueTasks: [],
            dependencyConflicts: [],
          };
        }

        setForecast(extractedForecast);
      } catch (error) {
        // Failed to load forecast - return incomplete by default
        setForecast({
          status: 'INCOMPLETE',
          plannedFinishDate: null,
          finishTask: null,
          remainingTaskCount: 0,
          incompleteReason: 'Failed to load forecast. Showing default incomplete state.',
          warnings: [],
          missingDueDateCount: 1,
          missingDueDateTasks: [],
          overdueCount: 0,
          overdueTasks: [],
          dependencyConflicts: [],
        });
      } finally {
        isLoading.current = false;
      }
    }

    void loadForecast();

    return () => {
      isLoading.current = false;
    };
  }, [projectId]);

  return forecast;
}
