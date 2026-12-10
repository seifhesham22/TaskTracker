import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { CreateSprintResult, SprintSummary } from '../../hooks/useProjectSprints';
import type { ProjectRole } from '../../domain/models';
import { formatSprintStatus, isSprintActive, isSprintClosed } from '../../domain/sprint';
import './SprintList.css';

export interface SprintListProps {
  readonly projectName?: string | null;
  readonly boardsWithSprints: readonly Array<{
    boardId: string;
    name: string;
    sprints: readonly CreateSprintResult[];
  }>;
  readonly onOpenCreateModal: (boardId: string, boardName: string) => void;
  readonly onCloseSprint?: (sprint: CreateSprintResult) => void;
  readonly onDeleteSprint?: (sprint: CreateSprintResult) => void;
}

export function SprintList({
  projectName,
  boardsWithSprints,
  onOpenCreateModal,
  onCloseSprint,
  onDeleteSprint,
}: SprintListProps) {
  const navigate = useNavigate();
  
  const formattedBoards = boardsWithSprints.map((boardInfo) => ({
    boardId: boardInfo.boardId,
    name: boardInfo.name,
    sprints: boardInfo.sprints.map((sprint) => ({
      ...sprint,
      projectId: sprint.projectId || '',
    })),
  }));

  const hasActiveSprints = formattedBoards.some(
    (board) => board.sprints.some((sprint) => isSprintActive(sprint.status))
  );

  if (formattedBoards.length === 0) {
    return null;
  }

  return (
    <div className="sprint-list" data-testid="sprint-list">
      <header className="sprint-list-header">
        <h2>Sprints</h2>
        <button
          type="button"
          className="btn btn-primary sprint-create-btn"
          onClick={() => onOpenCreateModal('', '')}
          disabled={hasActiveSprints}
          data-testid="create-sprint-btn"
          aria-label={`Create new sprint${hasActiveSprints ? ' - board has active sprint' : ''}`}
        >
          Create Sprint
        </button>
      </header>

      <div className="sprint-list-content">
        {formattedBoards.map((board) => (
          <div key={board.boardId} className="sprint-board-section">
            <div className="sprint-board-title">{board.name}</div>
            
            {board.sprints.length === 0 ? (
              <p className="sprint-board-empty">No sprints on this board yet.</p>
            ) : (
              board.sprints.map((sprint) => (
                <div
                  key={sprint.id}
                  className={`sprint-card sprint-card--${formatSprintStatus(sprint.status).toLowerCase()}`}
                  data-testid={`sprint-card-${sprint.id}`}
                  role="article"
                >
                  <div className="sprint-card-header">
                    <h3 className="sprint-name">{sprint.name}</h3>
                    <span className={`status-badge status-badge--${formatSprintStatus(sprint.status).toLowerCase()}`}>
                      {formatSprintStatus(sprint.status)}
                    </span>
                  </div>

                  <div className="sprint-details">
                    <p className="sprint-duration">Duration: {sprint.durationDays} days</p>
                    
                    {isSprintActive(sprint.status) ? (
                      <>
                        <div className="sprint-dates">
                          <span>Start:</span>
                          <time dateTime={sprint.startDate || ''}>
                            {sprint.startDate
                              ? new Date(sprint.startDate).toLocaleDateString()
                              : '—'}
                          </time>
                          <span>End:</span>
                          <time dateTime={sprint.endDate || ''}>
                            {sprint.endDate
                              ? new Date(sprint.endDate).toLocaleDateString()
                              : 'TBD'}
                          </time>
                        </div>

                        {(onCloseSprint || onDeleteSprint) && (
                          <div className="sprint-actions">
                            {onCloseSprint && isSprintActive(sprint.status) && (
                              <button
                                type="button"
                                className="btn btn-danger sprint-action-btn close-sprint-btn"
                                onClick={() => onCloseSprint?.(sprint)}
                                data-testid={`close-sprint-btn-${sprint.id}`}
                              >
                                Close Sprint
                              </button>
                            )}
                            {onDeleteSprint && (
                              <button
                                type="button"
                                className="btn btn-warning sprint-action-btn delete-sprint-btn"
                                onClick={() => onDeleteSprint?.(sprint)}
                                data-testid={`delete-sprint-btn-${sprint.id}`}
                              >
                                Delete Sprint
                              </button>
                            )}
                          </div>
                        )}
                      </>
                    ) : isSprintClosed(sprint.status) ? (
                      <p className="sprint-closed">Completed</p>
                    ) : (
                      <span className="sprint-planned-badge">Planned</span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
