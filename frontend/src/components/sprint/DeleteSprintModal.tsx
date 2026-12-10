import { useState, type FormEvent } from 'react';
import type { DeleteSprintInput, SprintError } from '../../api/services/SprintService';
import { createSprintErrorMessage } from '../../domain/sprint';

export interface DeleteSprintModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (input: DeleteSprintInput) => Promise<void>;
  sprintId: string;
  sprintName: string;
  onSprintDeleted?: (sprintId: string) => void;
}

export function DeleteSprintModal({
  isOpen,
  onClose,
  onSubmit,
  sprintId,
  sprintName,
  onSprintDeleted,
}: DeleteSprintModalProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!isOpen) {
    return null;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    setIsSubmitting(true);
    try {
      await onSubmit({ sprintId });
      onSprintDeleted?.(sprintId);
      onClose();
    } catch (error) {
      const sprintError = error as SprintError;
      setErrorMessage(createSprintErrorMessage(sprintError));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay delete-sprint-modal-overlay" onClick={onClose}>
      <div
        className="delete-sprint-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-sprint-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="delete-sprint-modal-header">
          <h2 id="delete-sprint-title">Delete Sprint</h2>
          <p className="delete-spring-modal-subtitle">
            Permanently delete this sprint. All tasks will return to the backlog.
          </p>
        </header>

        <form onSubmit={handleSubmit} noValidate>
          <div className="delete-sprint-form">
            {errorMessage && (
              <div className="form-error" role="alert">
                {errorMessage}
              </div>
            )}

            <div className="form-actions">
              <button
                type="submit"
                className="btn btn-warning delete-sprint-submit-btn"
                disabled={isSubmitting}
                data-testid="delete-sprint-submit-btn"
              >
                {isSubmitting ? 'Deleting...' : 'Delete Sprint'}
              </button>

              <button
                type="button"
                className="btn btn-secondary delete-sprint-cancel-btn"
                onClick={onClose}
                disabled={isSubmitting}
                data-testid="delete-sprint-cancel-btn"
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
