import { useState, type FormEvent } from 'react';
import type { CloseSprintInput, CloseSprintResult, SprintError } from '../../api/services/SprintService';
import { createSprintErrorMessage } from '../../domain/sprint';

export interface CloseSprintModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (input: CloseSprintInput) => Promise<CloseSprintResult>;
  sprintId: string;
  sprintName: string;
  onSprintClosed?: (result: CloseSprintResult) => void;
}

export function CloseSprintModal({
  isOpen,
  onClose,
  onSubmit,
  sprintId,
  sprintName,
  onSprintClosed,
}: CloseSprintModalProps) {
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
      const result = await onSubmit({ sprintId });
      onSprintClosed?.(result);
      onClose();
    } catch (error) {
      const sprintError = error as SprintError;
      setErrorMessage(createSprintErrorMessage(sprintError));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay close-sprint-modal-overlay" onClick={onClose}>
      <div
        className="close-sprint-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="close-sprint-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="close-sprint-modal-header">
          <h2 id="close-sprint-title">Close Sprint</h2>
          <p className="close-spring-modal-subtitle">
            Finish this sprint. Unfinished tasks will return to the backlog.
          </p>
        </header>

        <form onSubmit={handleSubmit} noValidate>
          <div className="close-sprint-form">
            {errorMessage && (
              <div className="form-error" role="alert">
                {errorMessage}
              </div>
            )}

            <div className="form-actions">
              <button
                type="submit"
                className="btn btn-danger close-sprint-submit-btn"
                disabled={isSubmitting}
                data-testid="close-sprint-submit-btn"
              >
                {isSubmitting ? 'Closing...' : 'Close Sprint'}
              </button>

              <button
                type="button"
                className="btn btn-secondary close-sprint-cancel-btn"
                onClick={onClose}
                disabled={isSubmitting}
                data-testid="close-sprint-cancel-btn"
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
