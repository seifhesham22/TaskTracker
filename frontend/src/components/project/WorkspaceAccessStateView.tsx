import type { ProjectAccessState } from '../../domain/projectAccess';
import { PROJECT_LIST_COPY } from '../../domain/projectList';
import { ProjectAccessView } from '../access/ProjectAccessView';

export interface WorkspaceAccessStateViewProps {
  readonly accessState: Exclude<ProjectAccessState, 'permitted'>;
  readonly onRetry: () => void;
  readonly onBackToProjects: () => void;
  readonly onLogin: () => void;
}

export function WorkspaceAccessStateView({
  accessState,
  onRetry,
  onBackToProjects,
  onLogin,
}: WorkspaceAccessStateViewProps) {
  if (accessState === 'session_expired' || accessState === 'connection_error') {
    return (
      <ProjectAccessView
        accessState={accessState}
        onRetry={onRetry}
        onBackToProjects={onBackToProjects}
        onLogin={onLogin}
      />
    );
  }

  if (accessState === 'checking') {
    return (
      <div className="workspace-page" data-testid="project-workspace-page">
        <section
          className="workspace-card"
          role="status"
          aria-busy="true"
          aria-live="polite"
          data-testid="workspace-checking"
        >
          <header className="workspace-header">
            <h1 className="workspace-title">{PROJECT_LIST_COPY.checkingTitle}</h1>
            <p className="workspace-subtitle">{PROJECT_LIST_COPY.checkingSubtitle}</p>
          </header>

          <div className="workspace-status-box">
            <p>{PROJECT_LIST_COPY.checkingStatus}</p>
          </div>

          <button
            type="button"
            className="workspace-btn-secondary workspace-btn-disabled"
            disabled
            aria-disabled="true"
            data-testid="workspace-back-to-projects-btn"
          >
            Back to projects
          </button>
        </section>
      </div>
    );
  }

  return (
    <div className="workspace-page" data-testid="project-workspace-page">
      <section
        className="workspace-card"
        role="alert"
        data-testid="workspace-unavailable"
      >
        <header className="workspace-header">
          <h1 className="workspace-title">{PROJECT_LIST_COPY.unavailableTitle}</h1>
          <p className="workspace-subtitle">{PROJECT_LIST_COPY.unavailableSubtitle}</p>
        </header>

        <div className="workspace-status-box">
          <p>{PROJECT_LIST_COPY.unavailableGuidance}</p>
        </div>

        <button
          type="button"
          className="workspace-btn-secondary"
          onClick={onBackToProjects}
          data-testid="workspace-back-to-projects-btn"
        >
          Back to projects
        </button>
      </section>
    </div>
  );
}
