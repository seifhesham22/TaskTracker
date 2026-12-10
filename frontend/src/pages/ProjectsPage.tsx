import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { ProjectSummary } from '../api/services/AuthService';
import { useAuth } from '../auth/useAuth';
import { ProjectAccessView } from '../components/access/ProjectAccessView';
import { CreateProjectModal } from '../components/project/CreateProjectModal';
import { ProjectListCard } from '../components/project/ProjectListCard';
import { ProjectsStateView } from '../components/project/ProjectsStateView';
import { useActiveProject } from '../context/activeProjectContextDef';
import { PROJECT_LIST_COPY } from '../domain/projectList';
import { useProjects } from '../hooks/useProjects';
import './ProjectsPage.css';

export function ProjectsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const {
    projects,
    isLoading,
    isRefreshing,
    error,
    refreshError,
    accessState,
    reload,
    createProject,
  } = useProjects(user?.id);
  const { setActiveProject } = useActiveProject();
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [createdBanner, setCreatedBanner] = useState<string | null>(null);

  if (accessState === 'session_expired') {
    return (
      <ProjectAccessView
        accessState="session_expired"
        onLogin={() => navigate('/login')}
        onBackToProjects={() => navigate('/projects')}
      />
    );
  }

  const handleSelectProject = (project: ProjectSummary) => {
    const firstBoardId =
      project.boards && project.boards.length > 0 ? project.boards[0].id : null;
    setActiveProject(project.id, firstBoardId, project.name);
  };

  const handleSelectBoard = (project: ProjectSummary, boardId: string) => {
    setActiveProject(project.id, boardId, project.name);
  };

  const handleOpenCreateModal = () => {
    setCreatedBanner(null);
    setIsCreateModalOpen(true);
  };

  return (
    <div className="projects-page" data-testid="projects-page">
      <section className="projects-card-container">
        <header className="projects-header">
          <h1
            className="projects-title"
            aria-label="Available Projects - Your projects"
          >
            {PROJECT_LIST_COPY.title}
          </h1>
          <p className="projects-subtitle">{PROJECT_LIST_COPY.subtitle}</p>
        </header>

      {!isLoading && !error && projects.length > 0 && (
        <>
          {createdBanner && (
            <div
              className="projects-status-box"
              role="status"
              data-testid="project-created-banner"
            >
              <p>{createdBanner}</p>
            </div>
          )}

          <div className="projects-grid">
            {projects.map((project) => {
              return (
                <ProjectListCard
                  key={project.id}
                  project={project}
                  onSelectProject={handleSelectProject}
                  onSelectBoard={handleSelectBoard}
                />
              );
            })}
          </div>

          <div className="projects-footer-actions">
            {refreshError && (
              <div
                className="projects-error-box"
                role="alert"
                data-testid="projects-refresh-error"
              >
                <p>{refreshError}</p>
              </div>
            )}

            {refreshError ? (
              <button
                type="button"
                className="projects-secondary-btn"
                data-testid="projects-refresh-retry-btn"
                onClick={reload}
                disabled={isRefreshing}
              >
                {isRefreshing ? PROJECT_LIST_COPY.refreshing : 'Try again'}
              </button>
            ) : (
              <button
                type="button"
                className="projects-secondary-btn"
                data-testid="refresh-projects-btn"
                onClick={reload}
                disabled={isRefreshing}
              >
                {isRefreshing ? PROJECT_LIST_COPY.refreshing : 'Refresh projects'}
              </button>
            )}

            <button
              type="button"
              className="projects-create-btn"
              data-testid="create-project-btn"
              onClick={handleOpenCreateModal}
            >
              Create project
            </button>
          </div>
        </>
      )}
          </div>
        )}

        {isLoading && <ProjectsStateView variant="loading" />}

        {error && !isLoading && (
          <ProjectsStateView variant="error" onRetry={reload} />
        )}

        {!isLoading && !error && projects.length === 0 && (
          <ProjectsStateView
            variant="empty"
            isRefreshing={isRefreshing}
            onCreateProject={handleOpenCreateModal}
            onRefresh={reload}
          />
        )}

        {!isLoading && !error && projects.length > 0 && (
          <>
            {refreshError && (
              <div
                className="projects-error-box"
                role="alert"
                data-testid="projects-refresh-error"
              >
                <p>{refreshError}</p>
              </div>
            )}

            <div className="projects-list" data-testid="projects-list">
              {projects.map((project) => (
                <ProjectListCard
                  key={project.id}
                  project={project}
                  onSelectProject={handleSelectProject}
                  onSelectBoard={handleSelectBoard}
                />
              ))}
            </div>

            <div className="projects-footer-actions">
              {refreshError ? (
                <button
                  type="button"
                  className="projects-secondary-btn"
                  data-testid="projects-refresh-retry-btn"
                  onClick={reload}
                  disabled={isRefreshing}
                >
                  {isRefreshing ? PROJECT_LIST_COPY.refreshing : 'Try again'}
                </button>
              ) : (
                <button
                  type="button"
                  className="projects-secondary-btn"
                  data-testid="refresh-projects-btn"
                  onClick={reload}
                  disabled={isRefreshing}
                >
                  {isRefreshing ? PROJECT_LIST_COPY.refreshing : 'Refresh projects'}
                </button>
              )}

              <button
                type="button"
                className="projects-create-btn"
                data-testid="create-project-btn"
                onClick={handleOpenCreateModal}
              >
                Create project
              </button>
            </div>
          </>
        )}
      </section>

      <CreateProjectModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onSubmit={createProject}
        onSuccess={() => {
          setCreatedBanner('✓ Project created. You are the Owner.');
        }}
      />
    </div>
  );
}
