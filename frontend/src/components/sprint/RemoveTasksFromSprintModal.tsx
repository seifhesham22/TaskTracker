import { useState, type FormEvent } from 'react';
import type { RemoveTasksFromSprintInput, SprintError } from '../../api/services/SprintService';
import { createSprintErrorMessage } from '../../domain/sprint';

export interface RemoveTasksFromSprintModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (input: RemoveTasksFromSprintInput) => Promise<void>;
  sprintId: string;
  sprintName: string;
  sprintTasks: readonly Array<{ id: string; readableId: string; title: string }>;
  selectedTaskIds: readonly string[];
  onTaskRemoved?: (result: { removedTaskCount: number; tasks: readonly Array<{ id: string; readableId: string; title: string }> }) => void;
}

export function RemoveTasksFromSprintModal({
  isOpen,
  onClose,
  onSubmit,
  sprintId,
  sprintName,
  sprintTasks,
  selectedTaskIds,
  onTaskRemoved,
}: RemoveTasksFromSprintModalProps) {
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
      onTaskRemoved?.({ removedTaskCount: selectedTaskIds.length, tasks: [] });
      onClose();
    } catch (error) {
      const sprintError = error as SprintError;
      setErrorMessage(createSprintErrorMessage(sprintError));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay remove-tasks-modal-overlay" onClick={onClose}>
      <div
        className="remove-tasks-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="remove-tasks-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="remove-tasks-modal-header">
          <h2 id="remove-tasks-title">Remove Tasks from Sprint</h2>
          <p className="remove-tasks-modal-subtitle">
            Moving {selectedTaskIds.length} task{selectedTaskIds.length !== 1 ? 's' : ''} back to backlog
          </p>
        </header>

        <form onSubmit={handleSubmit} noValidate>
          <div className="remove-tasks-form">
            {errorMessage && (
              <div className="form-error" role="alert">
                {errorMessage}
              </div>
            )}

            <div className="task-list-preview">
              <h3>Selected Tasks:</h3>
              <ul className="task-list">
                {selectedTaskIds.map((taskId) => {
                  const task = sprintTasks.find((t) => t.id === taskId);
                  return task ? (
                    <li key={taskId} className="task-item">
                      <span>{task.readableId}</span>
                      <span className="task-title">{task.title}</span>
                    </li>
                  ) : null;
                })}
              </ul>
            </div>

            <div className="form-actions">
              <button
                type="submit"
                className="btn btn-secondary remove-tasks-submit-btn"
                disabled={isSubmitting}
                data-testid="remove-tasks-submit-btn"
              >
                {isSubmitting ? 'Removing...' : `Remove ${selectedTaskIds.length} Task${selectedTaskIds.length !== 1 ? 's' : ''}`}
              </button>

              <button
                type="button"
                className="btn btn-secondary remove-tasks-cancel-btn"
                onClick={onClose}
                disabled={isSubmitting}
                data-testid="remove-tasks-cancel-btn"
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
