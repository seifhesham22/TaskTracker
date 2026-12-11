import './BoardHeader.css';

export interface BoardHeaderProps {
  readonly projectName?: string | null;
  readonly boardName?: string | null;
  readonly taskCount: number;
  readonly onOpenCreateTask: () => void;
  readonly sprints?: ReadonlyArray<{ id: string; name: string; status: string }>;
  readonly isOwner?: boolean;
  readonly onOpenSprintModal?: () => void;
}

export function BoardHeader({
  projectName,
  boardName,
  taskCount,
  onOpenCreateTask,
  sprints = [],
  isOwner = false,
  onOpenSprintModal,
}: BoardHeaderProps) {
  return (
    <div className="board-header">
      <div>
        <p className="crumb">
          {projectName || 'Test Project'}{' '}
          <img src="/assets/03b1a.svg" alt="" width="14" height="14" /> Boards
        </p>
        <div className="board-name">
          <h1 className="board-name__title">{boardName || 'Test Board'}</h1>
          <span className="board-name__count">{taskCount} tasks</span>
          
          {sprints.length > 0 && (
            <div className="board-sprints-indicator">
              <span className="sprints-badge">
                Active: {sprints.filter(s => s.status === 'ACTIVE').length} | 
                Planned: {sprints.filter(s => s.status === 'PLANNED').length} | 
                Closed: {sprints.filter(s => s.status === 'CLOSED').length}
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="board-header__actions">
        <button
          type="button"
          className="button button-dark"
          onClick={onOpenCreateTask}
          data-testid="create-task-btn"
        >
          <img src="/assets/57429.svg" alt="" width="16" height="16" />
          New task
        </button>

        {isOwner && onOpenSprintModal && (
          <button
            type="button"
            className="button button-secondary"
            onClick={onOpenSprintModal}
            data-testid="create-sprint-btn"
          >
            <img src="/assets/57429.svg" alt="" width="16" height="16" />
            New sprint
          </button>
        )}
      </div>
    </div>
  );
}
