import { useEffect, useRef, useState } from 'react';
import type { TaskItem, UpdateTaskInput } from '../../domain/models';
import {
  TASK_SCHEDULE_COPY,
  TaskScheduleDomain,
  type TaskScheduleDraft,
} from '../../domain/taskSchedule';
import { taskScheduleValidator } from '../../domain/validators/TaskScheduleValidator';
import { AccessibleDateCalendarPicker } from './AccessibleDateCalendarPicker';
import { DiscardChangesDialog } from './DiscardChangesDialog';
import './TaskScheduleModal.css';

export interface TaskScheduleModalProps {
  readonly task: TaskItem | null;
  readonly projectName?: string | null;
  readonly boardName?: string | null;
  readonly userRole?: string | null;
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly onSubmit: (input: UpdateTaskInput) => Promise<TaskItem | boolean>;
  readonly onSuccess?: (updatedTask: TaskItem) => void;
}

export function TaskScheduleModal({
  task,
  projectName,
  boardName,
  userRole,
  isOpen,
  onClose,
  onSubmit,
  onSuccess,
}: TaskScheduleModalProps) {
  if (!isOpen || !task) {
    return null;
  }

  return (
    <TaskScheduleModalContent
      key={`${task.id}-${isOpen}`}
      task={task}
      projectName={projectName}
      boardName={boardName}
      userRole={userRole}
      onClose={onClose}
      onSubmit={onSubmit}
      onSuccess={onSuccess}
    />
  );
}

interface TaskScheduleModalContentProps {
  readonly task: TaskItem;
  readonly projectName?: string | null;
  readonly boardName?: string | null;
  readonly userRole?: string | null;
  readonly onClose: () => void;
  readonly onSubmit: (input: UpdateTaskInput) => Promise<TaskItem | boolean>;
  readonly onSuccess?: (updatedTask: TaskItem) => void;
}

function TaskScheduleModalContent({
  task,
  projectName,
  boardName,
  userRole,
  onClose,
  onSubmit,
  onSuccess,
}: TaskScheduleModalContentProps) {
  const initialDraft: TaskScheduleDraft = {
    startDate: TaskScheduleDomain.isoToDateKey(task.startDate),
    dueDate: TaskScheduleDomain.isoToDateKey(task.dueDate),
  };

  const [savedDraft, setSavedDraft] = useState<TaskScheduleDraft>(initialDraft);
  const [startDate, setStartDate] = useState<string | null>(initialDraft.startDate);
  const [dueDate, setDueDate] = useState<string | null>(initialDraft.dueDate);
  const [activePicker, setActivePicker] = useState<'start' | 'due' | null>(null);
  const [dueError, setDueError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [savedOutcome, setSavedOutcome] = useState<'updated' | 'cleared' | null>(
    null
  );
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);

  const dueButtonRef = useRef<HTMLButtonElement>(null);

  const isReadOnly = userRole?.toUpperCase() === 'READER';
  const taskLabel = `${task.readableId} · ${task.title}`;
  const headerContext = [projectName, boardName].filter(Boolean).join(' / ') || 'Project';

  const isDirty =
    startDate !== savedDraft.startDate || dueDate !== savedDraft.dueDate;

  const isDraftCleared =
    savedOutcome === null &&
    startDate === null &&
    dueDate === null &&
    (savedDraft.startDate !== null || savedDraft.dueDate !== null);

  const hasAnyDraftDate = startDate !== null || dueDate !== null;

  const handleAttemptClose = () => {
    if (isSubmitting) return;
    if (activePicker !== null) {
      setActivePicker(null);
      return;
    }
    if (savedOutcome !== null || isReadOnly || !isDirty) {
      onClose();
      return;
    }
    setShowDiscardConfirm(true);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (showDiscardConfirm) {
          setShowDiscardConfirm(false);
          return;
        }
        if (isSubmitting) return;
        if (activePicker !== null) {
          setActivePicker(null);
          return;
        }
        if (savedOutcome !== null || isReadOnly || !isDirty) {
          onClose();
        } else {
          setShowDiscardConfirm(true);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    showDiscardConfirm,
    isSubmitting,
    activePicker,
    savedOutcome,
    isReadOnly,
    isDirty,
    onClose,
  ]);

  const handlePickerConfirm = (pickedKey: string | null) => {
    if (activePicker === 'start') {
      setStartDate(pickedKey);
      const check = taskScheduleValidator.validate({
        startDate: pickedKey,
        dueDate,
      });
      setDueError(check.errors.dueDate ?? null);
    } else if (activePicker === 'due') {
      setDueDate(pickedKey);
      const check = taskScheduleValidator.validate({
        startDate,
        dueDate: pickedKey,
      });
      setDueError(check.errors.dueDate ?? null);
    }
    setSaveError(null);
    setActivePicker(null);
  };

  const handleClearDatesDraft = () => {
    if (isSubmitting) return;
    setStartDate(null);
    setDueDate(null);
    setDueError(null);
    setSaveError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || isReadOnly) return;

    const validation = taskScheduleValidator.validate({ startDate, dueDate });
    if (!validation.isValid) {
      setDueError(validation.errors.dueDate ?? TASK_SCHEDULE_COPY.dueBeforeStart);
      dueButtonRef.current?.focus();
      return;
    }

    const updateInput = TaskScheduleDomain.buildScheduleUpdateInput(
      task.id,
      savedDraft,
      { startDate, dueDate }
    );

    if (!updateInput) {
      onClose();
      return;
    }

    setDueError(null);
    setSaveError(null);
    setIsSubmitting(true);

    try {
      const result = await onSubmit(updateInput);
      if (result) {
        const updatedTask: TaskItem =
          typeof result === 'object'
            ? result
            : {
                ...task,
                startDate:
                  updateInput.startDate !== undefined
                    ? updateInput.startDate
                    : task.startDate,
                dueDate:
                  updateInput.dueDate !== undefined
                    ? updateInput.dueDate
                    : task.dueDate,
              };

        const newSaved: TaskScheduleDraft = {
          startDate: TaskScheduleDomain.isoToDateKey(updatedTask.startDate),
          dueDate: TaskScheduleDomain.isoToDateKey(updatedTask.dueDate),
        };
        const hadSavedBefore =
          savedDraft.startDate !== null || savedDraft.dueDate !== null;
        const nowBothCleared =
          newSaved.startDate === null && newSaved.dueDate === null;

        setSavedDraft(newSaved);
        setStartDate(newSaved.startDate);
        setDueDate(newSaved.dueDate);
        setSavedOutcome(hadSavedBefore && nowBothCleared ? 'cleared' : 'updated');

        if (onSuccess) {
          onSuccess(updatedTask);
        }
      }
    } catch (err: unknown) {
      const errMessage = err instanceof Error ? err.message : '';
      if (errMessage.toLowerCase().includes('before the start date')) {
        setDueError(TASK_SCHEDULE_COPY.dueBeforeStart);
        dueButtonRef.current?.focus();
      } else {
        setSaveError(TASK_SCHEDULE_COPY.saveFailed);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <div
        className="schedule-modal-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-schedule-heading"
        data-testid="task-schedule-dialog"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            handleAttemptClose();
          }
        }}
      >
        <div className="schedule-modal-card">
          <div className="schedule-modal-topbar">
            <span className="schedule-modal-context">{headerContext}</span>
            <button
              type="button"
              className="schedule-modal-close"
              aria-label="Close"
              onClick={handleAttemptClose}
              disabled={isSubmitting}
            >
              ×
            </button>
          </div>

          {activePicker !== null ? (
            <AccessibleDateCalendarPicker
              mode={activePicker}
              taskLabel={taskLabel}
              initialDateKey={activePicker === 'start' ? startDate : dueDate}
              fallbackDateKey={activePicker === 'start' ? dueDate : startDate}
              onConfirm={handlePickerConfirm}
              onCancel={() => setActivePicker(null)}
            />
          ) : (
            <form
              className="schedule-modal-form"
              onSubmit={handleSave}
              noValidate
            >
              <header className="schedule-modal-header">
                <h3 id="task-schedule-heading" className="schedule-modal-title">
                  {TASK_SCHEDULE_COPY.title}
                </h3>
                <p className="schedule-modal-subtitle">{taskLabel}</p>
              </header>

              <div className="schedule-field-group">
                <label
                  htmlFor="schedule-start-date-btn"
                  className="schedule-field-label"
                >
                  {TASK_SCHEDULE_COPY.startLabel}
                </label>
                <button
                  id="schedule-start-date-btn"
                  type="button"
                  className="schedule-date-control"
                  data-testid="schedule-start-date-btn"
                  disabled={isSubmitting || isReadOnly || savedOutcome !== null}
                  onClick={() => setActivePicker('start')}
                >
                  <span>
                    {TaskScheduleDomain.formatScheduleShortDate(startDate)}
                  </span>
                </button>
              </div>

              <div className="schedule-field-group">
                <label
                  htmlFor="schedule-due-date-btn"
                  className="schedule-field-label"
                >
                  {TASK_SCHEDULE_COPY.dueLabel}
                </label>
                <button
                  ref={dueButtonRef}
                  id="schedule-due-date-btn"
                  type="button"
                  className={`schedule-date-control ${dueError ? 'has-error' : ''}`}
                  data-testid="schedule-due-date-btn"
                  disabled={isSubmitting || isReadOnly || savedOutcome !== null}
                  aria-invalid={dueError ? 'true' : undefined}
                  aria-describedby={dueError ? 'schedule-due-error' : undefined}
                  onClick={() => setActivePicker('due')}
                >
                  <span>
                    {TaskScheduleDomain.formatScheduleShortDate(dueDate)}
                  </span>
                </button>
                {dueError && (
                  <p
                    id="schedule-due-error"
                    className="schedule-field-error"
                    role="alert"
                    data-testid="schedule-due-error"
                  >
                    {dueError}
                  </p>
                )}
              </div>

              {isReadOnly ? (
                <>
                  <div
                    className="schedule-status-box"
                    role="status"
                    data-testid="schedule-readonly-notice"
                  >
                    <p>{TASK_SCHEDULE_COPY.readOnlyNotice}</p>
                  </div>
                  <button
                    type="button"
                    className="schedule-btn-secondary"
                    data-testid="schedule-back-to-task-btn"
                    onClick={onClose}
                  >
                    {TASK_SCHEDULE_COPY.backToTask}
                  </button>
                </>
              ) : savedOutcome !== null ? (
                <>
                  <div
                    className="schedule-status-box"
                    role="status"
                    aria-live="polite"
                    data-testid="schedule-saved-banner"
                  >
                    <p>
                      {savedOutcome === 'cleared'
                        ? TASK_SCHEDULE_COPY.clearedSavedBanner
                        : TASK_SCHEDULE_COPY.savedBanner}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="schedule-btn-secondary"
                    data-testid="schedule-back-to-task-btn"
                    onClick={onClose}
                  >
                    {TASK_SCHEDULE_COPY.backToTask}
                  </button>
                </>
              ) : (
                <>
                  {saveError && (
                    <div
                      className="schedule-error-box"
                      role="alert"
                      data-testid="schedule-save-error"
                    >
                      <p>{saveError}</p>
                    </div>
                  )}

                  {isDraftCleared && (
                    <div
                      className="schedule-status-box"
                      role="status"
                      data-testid="schedule-draft-cleared-banner"
                    >
                      <p>{TASK_SCHEDULE_COPY.draftClearedBanner}</p>
                    </div>
                  )}

                  {!saveError && !isDraftCleared && (
                    <p className="schedule-helper-text">
                      {TASK_SCHEDULE_COPY.helperText}
                    </p>
                  )}

                  <div className="schedule-modal-actions">
                    <button
                      type="submit"
                      className="schedule-btn-primary"
                      data-testid="schedule-save-btn"
                      disabled={isSubmitting}
                    >
                      {isSubmitting
                        ? TASK_SCHEDULE_COPY.saving
                        : TASK_SCHEDULE_COPY.saveChanges}
                    </button>

                    <button
                      type="button"
                      className="schedule-btn-secondary"
                      data-testid="schedule-cancel-btn"
                      disabled={isSubmitting}
                      onClick={handleAttemptClose}
                    >
                      {TASK_SCHEDULE_COPY.cancel}
                    </button>

                    {hasAnyDraftDate && !isSubmitting && (
                      <button
                        type="button"
                        className="schedule-btn-secondary"
                        data-testid="schedule-clear-dates-btn"
                        onClick={handleClearDatesDraft}
                      >
                        {TASK_SCHEDULE_COPY.clearDates}
                      </button>
                    )}
                  </div>
                </>
              )}
            </form>
          )}
        </div>
      </div>

      <DiscardChangesDialog
        isOpen={showDiscardConfirm}
        onKeepEditing={() => setShowDiscardConfirm(false)}
        onDiscard={() => {
          setShowDiscardConfirm(false);
          onClose();
        }}
      />
    </>
  );
}
