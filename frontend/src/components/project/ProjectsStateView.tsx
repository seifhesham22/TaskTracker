import { PROJECT_LIST_COPY } from '../../domain/projectList';

export interface ProjectsStateViewProps {
  readonly variant: 'loading' | 'empty' | 'error';
  readonly isRefreshing?: boolean;
  readonly onRetry?: () => void;
  readonly onRefresh?: () => void;
  readonly onCreateProject?: () => void;
}

export function ProjectsStateView({
  variant,
  isRefreshing = false,
  onRetry,
  onRefresh,
  onCreateProject,
}: ProjectsStateViewProps) {
  if (variant === 'loading') {
    return (
      <div
        className="projects-state-stack"
        role="status"
        aria-busy="true"
        aria-live="polite"
        data-testid="projects-loading-state"
      >
        <div className="projects-status-box">
          <p>{PROJECT_LIST_COPY.loading}</p>
        </div>
        <div className="projects-skeleton-card" aria-hidden="true" />
        <div className="projects-skeleton-card" aria-hidden="true" />
      </div>
    );
  }

  if (variant === 'error') {
    return (
      <div
        className="projects-state-stack"
        role="alert"
        data-testid="projects-error-state"
      >
        <div className="projects-error-box">
          <p>{PROJECT_LIST_COPY.initialLoadFailed}</p>
        </div>
        <button
          type="button"
          className="projects-primary-btn"
          data-testid="projects-retry-btn"
          onClick={onRetry}
        >
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="projects-state-stack" data-testid="projects-empty-state">
      <div className="projects-status-box">
        <p>{PROJECT_LIST_COPY.empty}</p>
      </div>
      <div className="projects-footer-actions">
        <button
          type="button"
          className="projects-primary-btn"
          data-testid="create-project-btn"
          onClick={onCreateProject}
        >
          Create project
        </button>
        {onRefresh && (
          <button
            type="button"
            className="projects-secondary-btn"
            data-testid="refresh-projects-btn"
            onClick={onRefresh}
            disabled={isRefreshing}
          >
            {isRefreshing ? PROJECT_LIST_COPY.refreshing : 'Refresh projects'}
          </button>
        )}
      </div>
    </div>
  );
}
