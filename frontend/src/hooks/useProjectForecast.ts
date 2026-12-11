import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { ProjectForecast } from '../api/services/AuthService';

export function useProjectForecast(projectId: string | null): ProjectForecast | null {
  const [forecast, setForecast] = useState<ProjectForecast | null>(null);
  const isLoading = useRef(false);

  useEffect(() => {
    if (!projectId) return;

    async function loadForecast(targetProjectId: string) {
      if (isLoading.current) return;
      isLoading.current = true;

      try {
        const summaryData = await api.projectSummary.fetchProjectSummary(targetProjectId);

        let extractedForecast: ProjectForecast | null = null;
        if (summaryData?.forecast && summaryData.forecast.status !== 'NO_REMAINING_WORK') {
          extractedForecast = summaryData.forecast;
        } else {
          extractedForecast = {
            status: 'INCOMPLETE',
            plannedFinishDate: undefined,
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
      } catch {
        setForecast({
          status: 'INCOMPLETE',
          plannedFinishDate: undefined,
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

    void loadForecast(projectId);

    return () => {
      isLoading.current = false;
    };
  }, [projectId]);

  return forecast;
}
