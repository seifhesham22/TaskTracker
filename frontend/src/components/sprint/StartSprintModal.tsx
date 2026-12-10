import { useState, type FormEvent } from 'react';
import type { StartSprintInput, SprintError } from '../../api/services/SprintService';
import { createSprintErrorMessage } from '../../domain/sprint';

export interface StartSprintModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (input: StartSprintInput) => Promise<void>;
  sprintId: string;
  sprintName: string;
  onSprintStarted?: (sprintId: string) => void;
}

export function StartSprintModal({
  isOpen,
  onClose,
  onSubmit,
  sprintId,
  sprintName,
  onSprintStarted,
}: StartSprintModalProps) {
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
      onSprintStarted?.(sprintId);
      onClose();
    } catch (error) {
      const sprintError = error as SprintError;
      setErrorMessage(createSprintErrorMessage(sprintError));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay start-sprint-modal-overlay" onClick={onClose}>
      <div
        className="start-sprint-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="start-sprint-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="start-sprint-modal-header">
          <h2 id="start-sprint-title">Start Sprint</h2>
          <p className="start-spring-modal-subtitle">Set the start date and begin this sprint</p>
        </header>

        <form onSubmit={handleSubmit} noValidate>
          <div className="start-sprint-form">
            {errorMessage && (
              <div className="form-error" role="alert">
                {errorMessage}
              </div>
            )}

            <div className="form-actions">
              <button
                type="submit"
                className="btn btn-primary start-sprint-submit-btn"
                disabled={isSubmitting}
                data-testid="start-sprint-submit-btn"
              >
                {isSubmitting ? 'Starting...' : 'Start Sprint'}
              </button>

              <button
                type="button"
                className="btn btn-secondary start-sprint-cancel-btn"
                onClick={onClose}
                disabled={isSubmitting}
                data-testid="start-sprint-cancel-btn"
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
