import { useProjectForecast } from '../hooks/useProjectForecast';
import type { ProjectSummary } from '../api/services/AuthService';

interface ProjectForecastDisplayProps {
  projectId: string;
  projectName: string;
}

export function ProjectForecastDisplay({ projectId, projectName }: ProjectForecastDisplayProps) {
  const forecast = useProjectForecast(projectId);

  if (!forecast) {
    return null;
  }

  return (
    <div className="project-forecast" data-testid="project-forecast">
      <h3 className="project-forecast-title">{`Planned Finish: ${formatDate(forecast.plannedFinishDate)}`}</h3>
      
      {forecast.status === 'INCOMPLETE' && forecast.incompleteReason && (
        <div className="project-forecast-incomplete" role="alert">
          <p>Incomplete Forecast: {forecast.incompleteReason}</p>
          {forecast.missingDueDateCount > 0 && (
            <p>{forecast.missingDueDateCount} task(s) missing due dates</p>
          )}
        </div>
      )}

      {forecast.warnings.length > 0 && (
        <div className="project-forecast-warnings">
          {forecast.warnings.map((warning, index) => (
            <p key={index}>{warning.message}</p>
          ))}
        </div>
      )}

      {forecast.overdueCount > 0 && (
        <div className="project-forecast-overdue" role="alert">
          <strong>{forecast.overdueCount} overdue task(s)</strong>
          <ul>
            {forecast.overdueTasks.map((task) => (
              <li key={task.id}>
                <a href={`/projects/${projectId}/tasks?id=${task.id}`}>
                  {task.readableId}: {task.title}
                </a>
                ({formatDate(task.dueDate)})
              </li>
            ))}
          </ul>
        </div>
      )}

      {forecast.dependencyConflicts.length > 0 && (
        <div className="project-forecast-conflicts" role="alert">
          <strong>Dependency Conflicts Detected</strong>
          <ul>
            {forecast.dependencyConflicts.map((conflict, index) => (
              <li key={index}>
                <a href={`/projects/${projectId}/tasks?id=${conflict.blockingTask.id}`}>
                  {conflict.blockingTask.readableId}: {conflict.blockingTask.title}
                </a>
                conflicts with <a href={`/projects/${projectId}/tasks?id=${conflict.blockedTask.id}`}>
                  {conflict.blockedTask.readableId}: {conflict.blockedTask.title}
                </a>
                ({conflict.overlapDays} day(s) overlap)
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="project-forecast-footer">
        <p>Based on remaining tasks. Update task due dates to refine forecast.</p>
      </div>
    </div>
  );
}

function formatDate(dateString: string | null): string {
  if (!dateString) return 'N/A';
  const date = new Date(dateString);
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}
