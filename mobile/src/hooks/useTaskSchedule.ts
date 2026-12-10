import { useEffect, useRef, useState } from 'react';

import {
  DATES_CLEARED,
  SCHEDULE_SAVED,
  SCHEDULE_SAVE_FAILED,
  sameSchedule,
  scheduleChanges,
  scheduleFromTask,
  toScheduleFailure,
  validateSchedule,
  type ScheduleErrors,
  type ScheduleValues,
} from '../domain/taskSchedule';
import type { Task, TaskDetails, UpdateTaskChanges } from '../domain/models';

export type SchedulePhase =
  | 'editing'
  /** The save is under way, or its outcome is being read back from the backend. */
  | 'saving'
  /** The backend confirmed it; `notice` says what was saved. */
  | 'saved'
  /** Cancel with changes: the design's inline “Discard your date changes?”. */
  | 'confirmDiscard';

/**
 * US-19: the Task schedule draft. Starts from the saved days, sends only the dates that changed
 * with the existing `updateTask`, and shows saved values only from the backend's answer. A failed
 * save keeps the draft; a save whose outcome is unknown is read back before it is called failed,
 * so a retry never repeats a change that already went through.
 */
export function useTaskSchedule({
  task,
  updateTask,
  readTask,
  recheckAccess,
}: {
  task: Task;
  updateTask: (taskId: string, changes: UpdateTaskChanges) => Promise<Task>;
  /** The task as the backend has it now, to settle a save whose outcome is unknown. */
  readTask: () => Promise<TaskDetails>;
  /**
   * A refused save (NOT_FOUND, AUTH_NOT_AUTHORIZED): the screen reads the task again, as on
   * resume. A lost membership replaces the screen; a lost role shows the Reader view.
   */
  recheckAccess: () => Promise<'kept' | 'lost' | 'unverified'>;
}) {
  const [saved, setSaved] = useState<ScheduleValues>(() => scheduleFromTask(task));
  const [values, setValues] = useState<ScheduleValues>(saved);
  const [errors, setErrors] = useState<ScheduleErrors>({});
  const [checked, setChecked] = useState(false);
  const [phase, setPhase] = useState<SchedulePhase>('editing');
  const [notice, setNotice] = useState<string | null>(null);
  /** Which field to send the screen reader to: the one to correct. */
  const [focusField, setFocusField] = useState<{ field: 'startDate' | 'dueDate'; at: number } | null>(null);
  // A ref, not state, so a second tap in the same frame is ignored too.
  const inFlight = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const changes = scheduleChanges(saved, values);
  const dirty = !sameSchedule(saved, values);

  const showInvalid = (next: ScheduleErrors) => {
    setErrors(next);
    if (next.dueDate) setFocusField({ field: 'dueDate', at: Date.now() });
    else if (next.startDate) setFocusField({ field: 'startDate', at: Date.now() });
  };

  const update = (next: Partial<ScheduleValues>) => {
    if (inFlight.current) return;
    const merged = { ...values, ...next };
    setValues(merged);
    setNotice(null);
    setPhase('editing');
    // After the first Save, keep the field messages in step with what is picked.
    if (checked) setErrors(validateSchedule(merged));
    else setErrors({});
  };

  /** Only the backend's answer becomes the saved schedule. */
  const confirm = (updated: Pick<Task, 'startDate' | 'dueDate'>) => {
    const confirmed = scheduleFromTask(updated);
    setSaved(confirmed);
    setValues(confirmed);
    setErrors({});
    setChecked(false);
    setNotice(!confirmed.startDate && !confirmed.dueDate ? DATES_CLEARED : SCHEDULE_SAVED);
    setPhase('saved');
  };

  const save = async () => {
    if (inFlight.current) return;
    setChecked(true);
    const invalid = validateSchedule(values);
    if (Object.keys(invalid).length > 0) {
      showInvalid(invalid);
      return;
    }
    if (!dirty) return;

    inFlight.current = true;
    const draft = values;
    setPhase('saving');
    setErrors({});
    try {
      const updated = await updateTask(task.id, changes);
      if (mounted.current) confirm(updated);
    } catch (error) {
      const failure = toScheduleFailure(error);
      if (failure.kind === 'invalid') {
        if (mounted.current) {
          setPhase('editing');
          showInvalid(failure.errors);
        }
      } else if (failure.kind === 'notFound' || failure.kind === 'denied') {
        const outcome = await recheckAccess();
        if (mounted.current && outcome === 'kept') {
          // Still allowed (a Reader now gets the Reader view instead of this form).
          setPhase('editing');
          setErrors({ form: SCHEDULE_SAVE_FAILED });
        }
      } else if (failure.kind === 'unknown') {
        // No answer: the backend may have saved it. Read the task before saying anything.
        try {
          const details = await readTask();
          if (mounted.current && sameSchedule(scheduleFromTask(details.task), draft)) {
            confirm(details.task);
            return;
          }
        } catch {
          // Still unknown: the draft stays and Save sends the same days again, which is harmless.
        }
        if (mounted.current) {
          setPhase('editing');
          setErrors({ form: SCHEDULE_SAVE_FAILED });
        }
      } else if (mounted.current) {
        setPhase('editing');
        setErrors({ form: failure.message });
      }
    } finally {
      inFlight.current = false;
    }
  };

  return {
    saved,
    values,
    errors,
    phase,
    notice,
    dirty,
    focusField,
    saving: phase === 'saving',
    setStartDate: (startDate: string | null) => update({ startDate }),
    setDueDate: (dueDate: string | null) => update({ dueDate }),
    /** Clear dates: both days leave the draft; nothing is saved until Save. */
    clearDates: () => update({ startDate: null, dueDate: null }),
    /** For press handlers, which must not receive a promise. */
    save: () => {
      void save();
    },
    /** Cancel: with changes, ask first (the design's inline question). */
    askDiscard: () => {
      if (!inFlight.current) setPhase('confirmDiscard');
    },
    keepEditing: () => setPhase('editing'),
    /** Discard changes: back to the saved days (the screen then returns to the task). */
    discard: () => {
      setValues(saved);
      setErrors({});
      setChecked(false);
      setNotice(null);
      setPhase('editing');
    },
  };
}
