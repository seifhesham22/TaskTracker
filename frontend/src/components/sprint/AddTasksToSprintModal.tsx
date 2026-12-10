import { useState, type FormEvent } from 'react';
import type { AddTasksToSprintInput, SprintError } from '../../api/services/SprintService';
import { createSprintErrorMessage } from '../../domain/sprint';

export interface AddTasksToSprintModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (input: AddTasksToSprintInput) => Promise<void>;
  sprintId: string;
  sprintName: string;
  backlogItems: readonly Array<{ id: string; readableId: string; title: string; storyPoints?: number }>;
  selectedTaskIds: readonly string[];
  onTaskAdded?: (result: { addedTaskCount: number; tasks: readonly Array<{ id: string; readableId: string; title: string }> }) => void;
}

export function AddTasksToSprintModal({
  isOpen,
  onClose,
  onSubmit,
  sprintId,
  sprintName,
  backlogItems,
  selectedTaskIds,
  onTaskAdded,
}: AddTasksToSprintModalProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!isOpen || selectedTaskIds.length === 0) {
    return null;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    setIsSubmitting(true);
    try {
      await onSubmit({ boardId: '', sprintId, taskIds: selectedTaskIds });
      onTaskAdded?.({ addedTaskCount: selectedTaskIds.length, tasks: [] });
      onClose();
    } catch (error) {
      const sprintError = error as SprintError;
      setErrorMessage(createSprintErrorMessage(sprintError));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay add-tasks-modal-overlay" onClick={onClose}>
      <div
        className="add-tasks-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-tasks-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="add-tasks-modal-header">
          <h2 id="add-tasks-title">Add Tasks to Sprint</h2>
          <p className="add-tasks-modal-subtitle">
            Moving {selectedTaskIds.length} task{selectedTaskIds.length !== 1 ? 's' : ''} from backlog to sprint
          </p>
        </header>

        <form onSubmit={handleSubmit} noValidate>
          <div className="add-tasks-form">
            {errorMessage && (
              <div className="form-error" role="alert">
                {errorMessage}
              </div>
            )}

            <div className="task-list-preview">
              <h3>Selected Tasks:</h3>
              <ul className="task-list">
                {selectedTaskIds.map((taskId) => {
                  const task = backlogItems.find((t) => t.id === taskId);
                  return task ? (
                    <li key={taskId} className="task-item">
                      <span>{task.readableId}</span>
                      <span className="task-title">{task.title}</span>
                      {task.storyPoints && (
                        <span className="story-points-badge">{task.storyPoints} points</span>
                      )}
                    </li>
                  ) : null;
                })}
              </ul>
            </div>

            <div className="form-actions">
              <button
                type="submit"
                className="btn btn-primary add-tasks-submit-btn"
                disabled={isSubmitting}
                data-testid="add-tasks-submit-btn"
              >
                {isSubmitting ? 'Adding...' : `Add ${selectedTaskIds.length} Task${selectedTaskIds.length !== 1 ? 's' : ''}`}
              </button>

              <button
                type="button"
                className="btn btn-secondary add-tasks-cancel-btn"
                onClick={onClose}
                disabled={isSubmitting}
                data-testid="add-tasks-cancel-btn"
              >
                Cancel
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
