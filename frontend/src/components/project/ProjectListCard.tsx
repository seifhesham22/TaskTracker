import { Link } from 'react-router';
import type { ProjectSummary } from '../../api/services/AuthService';
import { ProjectListFormatter } from '../../domain/projectList';

export interface ProjectListCardProps {
  readonly project: ProjectSummary;
  readonly onSelectProject: (project: ProjectSummary) => void;
  readonly onSelectBoard: (project: ProjectSummary, boardId: string) => void;
}

export function ProjectListCard({
  project,
  onSelectProject,
  onSelectBoard,
}: ProjectListCardProps) {
  const isOwner = project.role?.toUpperCase() === 'OWNER';

  return (
    <article
      className="project-card"
      aria-labelledby={`project-${project.id}`}
      data-testid={`project-card-${project.id}`}
    >
      <div className="project-card-header">
        <h2 id={`project-${project.id}`} className="project-card-title">
          {project.name}
        </h2>
        <div className="project-card-badges">
          <span className="project-badge-key">{project.key}</span>
          <span className="project-badge-role">{project.role}</span>
        </div>
      </div>

      <p className="project-role-text">
        {ProjectListFormatter.formatProjectAccessLabel(project.role)}
      </p>

      {project.description && (
        <p className="project-card-desc">{project.description}</p>
      )}

      <div className="project-card-actions">
        <Link
          to={`/projects/${project.id}`}
          className="project-open-btn"
          data-testid={`open-project-btn-${project.id}`}
          onClick={() => onSelectProject(project)}
        >
          Open project
        </Link>
      </div>

      <div className="project-boards-section">
        <div className="project-section-header">
          <h3 className="project-boards-title">Workspace links</h3>
          <div className="project-section-links">
            <Link
              to={`/projects/${project.id}/members`}
              className="project-members-link"
              data-testid={`project-members-link-${project.id}`}
              onClick={() => onSelectProject(project)}
            >
              Members →
            </Link>
            <Link
              to={`/projects/${project.id}/boards`}
              className="project-boards-link"
              data-testid={`project-boards-link-${project.id}`}
              onClick={() => onSelectProject(project)}
            >
              Boards →
            </Link>
            <Link
              to={`/projects/${project.id}/backlog`}
              className="project-backlog-link"
              data-testid={`project-backlog-link-${project.id}`}
              onClick={() => onSelectProject(project)}
            >
              Backlog →
            </Link>
            {isOwner && (
              <>
              <Link
                to={`/projects/${project.id}/timeline`}
                className="project-timeline-link"
                data-testid={`project-timeline-link-${project.id}`}
                onClick={() => onSelectProject(project)}
              >
                Timeline →
              </Link>
              <Link
                to={`/projects/${project.id}/workload`}
                className="project-workload-link"
                data-testid={`project-workload-link-${project.id}`}
                onClick={() => onSelectProject(project)}
              >
                Workload →
              </Link>
              </>
            )}
          </div>
        </div>

        {project.boards.length === 0 ? (
          <p className="project-card-desc">No boards available in this project.</p>
        ) : (
          <ul className="project-boards-list">
            {project.boards.map((board) => (
              <li key={board.id}>
                <Link
                  to={`/boards/${board.id}`}
                  className="project-board-link"
                  onClick={() => onSelectBoard(project, board.id)}
                >
                  {board.name} →
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}
