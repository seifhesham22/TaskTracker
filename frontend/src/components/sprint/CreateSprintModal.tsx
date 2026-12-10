import { useState, type FormEvent } from 'react';
import type { CreateSprintInput, SprintError } from '../../api/services/SprintService';
import { createSprintErrorMessage } from '../../api/services/SprintService';
import { SPRINT_COPY } from '../../domain/sprint';

export interface CreateSprintModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (input: CreateSprintInput) => Promise<void>;
  boardId?: string;
  boardName: string;
  onSprintCreated?: (sprintId: string, name: string, durationDays: number) => void;
}

export function CreateSprintModal({
  isOpen,
  onClose,
  onSubmit,
  boardId,
  boardName,
  onSprintCreated,
}: CreateSprintModalProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!isOpen) {
    return null;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const form = event.target as HTMLFormElement;
    const formData = new FormData(form);

    const input: CreateSprintInput = {
      boardId: boardId || '',
      name: String(formData.get('name')).trim(),
      durationDays: Number(formData.get('durationDays')),
    };

    if (!input.name) return;

    setIsSubmitting(true);
    try {
      await onSubmit(input);
      onSprintCreated?.(input.id, input.name, input.durationDays);
      onClose();
    } catch (error) {
      const sprintError = error as SprintError;
      setErrorMessage(createSprintErrorMessage(sprintError));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay create-sprint-modal-overlay" onClick={onClose}>
      <div
        className="create-sprint-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-sprint-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="create-sprint-modal-header">
          <h2 id="create-sprint-title">{SPRINT_COPY.createTitle}</h2>
          <p className="create-spring-modal-subtitle">{SPRINT_COPY.createSubtitle}</p>
        </header>

        <form onSubmit={handleSubmit} noValidate>
          <div className="create-sprint-form">
            <div className="form-group">
              <label htmlFor="create-sprint-name">
                {SPRINT_COPY.nameLabel}
              </label>
              <input
                id="create-sprint-name"
                name="name"
                type="text"
                className="form-input"
                placeholder={SPRINT_COPY.createTitle}
                required
                minLength={1}
                maxLength={100}
                aria-describedby="name-help"
              />
              <p id="name-help" className="help-text">
                {SPRINT_COPY.nameHelp}
              </p>
            </div>

            <div className="form-group">
              <label htmlFor="create-sprint-duration-days">
                {SPRINT_COPY.durationLabel}
              </label>
              <select
                id="create-sprint-duration-days"
                name="durationDays"
                className="form-select"
                defaultValue={14}
                aria-describedby="duration-help"
              >
                <option value={7}>{SPRINT_COPY.durationPresetWeek}</option>
                <option value={14}>{SPRINT_COPY.durationPresetTwoWeeks}</option>
                <option value={21}>{SPRINT_COPY.durationPresetThreeWeeks}</option>
                <option value={28}>{SPRINT_COPY.durationPresetMonth}</option>
              </select>
              <p id="duration-help" className="help-text">
                {SPRINT_COPY.durationHelp}
              </p>
            </div>

            {errorMessage && (
              <div className="form-error" role="alert">
                {errorMessage}
              </div>
            )}

            <div className="form-actions">
              <button
                type="submit"
                className="btn btn-primary create-sprint-submit-btn"
                disabled={isSubmitting}
                data-testid="create-sprint-submit-btn"
              >
                {isSubmitting ? 'Creating...' : 'Create Sprint'}
              </button>

              <button
                type="button"
                className="btn btn-secondary create-sprint-cancel-btn"
                onClick={onClose}
                disabled={isSubmitting}
                data-testid="create-sprint-cancel-btn"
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
