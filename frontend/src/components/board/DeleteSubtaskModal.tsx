import { useCallback, useRef, useState } from 'react';
import { useId } from 'react';
import type { TaskItem } from '../../domain/models';
import { SubtaskValidator } from '../../domain/validators/SubtaskValidator';
import './DeleteSubtaskModal.css';

export interface DeleteSubtaskModalProps {
  readonly task: TaskItem | null;
  readonly projectName?: string | null;
  readonly isOpen: boolean;
  readonly isSubmitting?: boolean;
  readonly serverError?: string | null;
  readonly onDelete: (taskId: string) => Promise<boolean>;
  readonly onCancel: () => void;
}

export function DeleteSubtaskModal({
  task,
  projectName,
  isOpen,
  isSubmitting = false,
  serverError,
  onDelete,
  onCancel,
}: DeleteSubtaskModalProps) {
  if (!isOpen || !task) {
    return null;
  }

  return (
    <DeleteSubtaskModalContent
      key={`${task.id}-${isOpen}`}
      task={task}
      projectName={projectName}
      isSubmitting={isSubmitting}
      serverError={serverError}
      onDelete={onDelete}
      onCancel={onCancel}
    />
  );
}

interface DeleteSubtaskModalContentProps {
  readonly task: TaskItem;
  readonly projectName?: string | null;
  readonly isSubmitting: boolean;
  readonly serverError?: string | null;
  readonly onDelete: (taskId: string) => Promise<boolean>;
  readonly onCancel: () => void;
}

function DeleteSubtaskModalContent({
  task,
  projectName,
  isSubmitting,
  serverError,
  onDelete,
  onCancel,
}: DeleteSubtaskModalContentProps) {
  const [isConfirming, setIsConfirming] = useState(false);
  const confirmTextRef = useRef<HTMLInputElement>(null);

  // No confirmation needed for tasks not in TO_DO or IN_PROGRESS (done/cancelled/subtasks of subtasks)
  const needsConfirmation = task.status === 'TO_DO' || task.status === 'IN_PROGRESS';

  const headingId = useId();
  const confirmTextId = useId();

  const handleConfirm = async () => {
    if (!confirmTextRef.current) return;
    
    const text = confirmTextRef.current.value.toLowerCase().trim();
    if (text !== 'yes') {
      return; // Cancel delete
    }

    try {
      await onDelete(task.id);
      onCancel();
    } catch {
      setIsConfirming(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && !isSubmitting) {
      onCancel();
    }
  };

  const displayProject = projectName || 'Project';

  return (
    <div
      className="subtask-modal-backdrop"
      onClick={() => {
        if (!isSubmitting) {
          onCancel();
        }
      }}
      onKeyDown={handleKeyDown}
      role="presentation"
    >
      <div
        className="subtask-modal delete-subtask-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        onClick={(e) => e.stopPropagation()}
        data-testid="delete-subtask-modal"
      >
        <div className="subtask-modal-header">
          <div>
            <p className="subtask-modal-eyebrow">
              {displayProject} / {task.readableId}
            </p>
            <h2 id={headingId} className="subtask-modal-title">
              Delete subtask?
            </h2>
          </div>
          <button
            type="button"
            className="subtask-modal-close"
            onClick={onCancel}
            disabled={isSubmitting}
            aria-label="Close dialog"
            data-testid="close-delete-subtask-modal"
          >
            ×
          </button>
        </div>

        <div className="subtask-parent-card">
          <p className="subtask-parent-label">TARGET TASK</p>
          <p className="subtask-parent-name">
            {task.readableId} · {task.title}
          </p>
          <p className="subtask-parent-status">{task.status}</p>
        </div>

        {serverError && (
          <div
            className="subtask-error-banner"
            role="alert"
            data-testid="delete-subtask-server-error"
          >
            {serverError}
          </div>
        )}

        {!needsConfirmation ? (
          /* Immediate delete - task is done/cancelled */
          <>
            <p className="subtask-warning-text">
              This subtask has no active work. Are you sure you want to delete it?
            </p>
            <div className="subtask-modal-actions" data-testid="delete-subtask-immediate-actions">
              <button
                type="button"
                className="subtask-button subtask-button-cancel"
                disabled={isSubmitting}
                onClick={onCancel}
                data-testid="cancel-delete-subtask"
              >
                Cancel
              </button>
              <button
                type="button"
                className="subtask-button subtask-button-submit danger"
                disabled={isSubmitting}
                onClick={() => onDelete(task.id)}
                data-testid="confirm-delete-subtask"
              >
                {isSubmitting ? '◌ Deleting…' : 'Delete'}
              </button>
            </div>
          </>
        ) : (
          /* Confirmation dialog */
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleConfirm();
            }}
            data-testid="delete-subtask-form"
          >
            <div className="subtask-confirm-container">
              <p className="subtask-warning-text">
                Are you sure you want to delete this subtask? This action cannot be undone.
              </p>

              <div
                className="subtask-confirm-input-group"
                role="alert"
                aria-labelledby={confirmTextId}
                data-testid="delete-subtask-confirm"
              >
                <input
                  id={confirmTextId}
                  type="text"
                  ref={confirmTextRef}
                  className="subtask-confirm-input"
                  placeholder="Type 'yes' to confirm"
                  aria-required="true"
                  disabled={isSubmitting}
                  data-testid="delete-subtask-confirmation-text"
                />
              </div>

              <div className="subtask-modal-actions">
                <button
                  type="button"
                  className="subtask-button subtask-button-cancel"
                  disabled={isSubmitting}
                  onClick={onCancel}
                  data-testid="cancel-delete-subtask-confirmation"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="subtask-button subtask-button-submit danger"
                  disabled={isSubmitting}
                  data-testid="confirm-delete-subtask-btn"
                >
                  {isSubmitting ? '◌ Deleting…' : 'Confirm delete'}
                </button>
              </div>
            </div>
          </form>
        )}

        <div className="subtask-modal-footnote">
          This action cannot be undone. Parent task {task.parentTaskId?.readableId || 'N/A'} will remain intact.
        </div>
      </div>
    </div>
  );
}
