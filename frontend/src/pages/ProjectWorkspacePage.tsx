import { Link, useNavigate, useParams } from 'react-router';
import { useAuth } from '../auth/useAuth';
import { WorkspaceAccessStateView } from '../components/project/WorkspaceAccessStateView';
import { ProjectForecastDisplay } from '../components/project/ProjectForecastDisplay';
import { useActiveProject } from '../context/activeProjectContextDef';
import { PROJECT_LIST_COPY, ProjectListFormatter } from '../domain/projectList';
import { useProjectWorkspace } from '../hooks/useProjectWorkspace';
import { useProjectForecast } from '../hooks/useProjectForecast';
import './ProjectWorkspacePage.css';

export function ProjectWorkspacePage() {
  const navigate = useNavigate();
  const { projectId } = useParams<{ projectId: string }>();
  const { user } = useAuth();
  const { setActiveProject } = useActiveProject();
  const { project, accessState, reload } = useProjectWorkspace(projectId, user?.id);
  
  // Get forecast for this project (may be null if not in projectSummary)
  const forecastDisplay = projectId ? useProjectForecast(projectId) : null;

  if (accessState !== 'permitted' || !project) {
    const nonPermittedState = accessState === 'permitted' ? 'unavailable' : accessState;
    return (
      <WorkspaceAccessStateView
        accessState={nonPermittedState}
        onRetry={reload}
        onBackToProjects={() => navigate('/projects')}
        onLogin={() => navigate('/login')}
      />
    );
  }

  const isOwner = project.role?.toUpperCase() === 'OWNER';

  return (
    <div className="workspace-page" data-testid="project-workspace-page">
      <section className="workspace-card" aria-labelledby="workspace-project-title">
        <header className="workspace-header">
          <h1 id="workspace-project-title" className="workspace-title">
            {project.name}
          </h1>
          <p className="workspace-subtitle">
            {ProjectListFormatter.formatWorkspaceRoleSubtitle(project.role)}
          </p>
        </header>

        {/* Project Finish Forecast Section */}
        {projectId && forecastDisplay && (
          <div className="project-forecast-section" data-testid="project-forecast-display">
            <ProjectForecastDisplay 
              projectId={projectId}
              projectName={project.name}
              forecastData={forecastDisplay}
            />
          </div>
        )}

        <div
          className="workspace-status-box"
          role="status"
          data-testid="workspace-opened-banner"
        >
          <p>{PROJECT_LIST_COPY.workspaceOpenedBanner}</p>
        </div>

        <div className="workspace-items-list">
          {project.boards.length === 0 ? (
            <div className="workspace-status-box" data-testid="workspace-no-boards">
              <p>No boards yet in this project.</p>
            </div>
          ) : (
            project.boards.map((board) => (
              <article
                key={board.id}
                className="workspace-item-card"
                data-testid={`workspace-board-card-${board.id}`}
              >
                <h2 className="workspace-item-title">{board.name}</h2>
                <p className="workspace-item-subtitle">Board · {project.name}</p>
                <Link
                  to={`/boards/${board.id}`}
                  className="workspace-btn-secondary"
                  data-testid={`workspace-open-board-${board.id}`}
                  onClick={() => setActiveProject(project.id, board.id, project.name)}
                >
                  Open board
                </Link>
              </article>
            ))
          )}

          <article
            className="workspace-item-card"
            data-testid="workspace-backlog-card"
          >
            <h2 className="workspace-item-title">{PROJECT_LIST_COPY.backlogCardTitle}</h2>
            <p className="workspace-item-subtitle">{PROJECT_LIST_COPY.backlogCardSubtitle}</p>
            <Link
              to={`/projects/${project.id}/backlog`}
              className="workspace-btn-secondary"
              data-testid="workspace-open-backlog-btn"
              onClick={() => {
                const firstBoardId =
                  project.boards && project.boards.length > 0 ? project.boards[0].id : null;
                setActiveProject(project.id, firstBoardId, project.name);
              }}
            >
              Open backlog
            </Link>
          </article>
        </div>

        <nav className="workspace-tools-nav" aria-label="Workspace tools">
          <Link
            to={`/projects/${project.id}/members`}
            className="workspace-tool-link"
            data-testid="workspace-members-link"
          >
            Members →
          </Link>
          <Link
            to={`/projects/${project.id}/boards`}
            className="workspace-tool-link"
            data-testid="workspace-boards-link"
          >
            Boards →
          </Link>
          {isOwner && (
            <Link
              to={`/projects/${project.id}/workload`}
              className="workspace-tool-link"
              data-testid="workspace-workload-link"
            >
              Workload →
            </Link>
          )}
        </nav>

        <button
          type="button"
          className="workspace-btn-secondary"
          data-testid="workspace-back-to-projects-btn"
          onClick={() => navigate('/projects')}
        >
          Back to projects
        </button>
      </section>
    </div>
  );
}
