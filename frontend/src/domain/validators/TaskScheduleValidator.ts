import { TASK_SCHEDULE_COPY, TaskScheduleDomain, type TaskScheduleDraft } from '../taskSchedule';
import type { IValidator, ValidationResult } from './IValidator';

export interface TaskScheduleValidationErrors {
  readonly startDate?: string;
  readonly dueDate?: string;
}

export class TaskScheduleValidator
  implements IValidator<TaskScheduleDraft, TaskScheduleValidationErrors>
{
  validate(input: TaskScheduleDraft): ValidationResult<TaskScheduleValidationErrors> {
    const errors: { startDate?: string; dueDate?: string } = {};

    const startKey = input.startDate ? TaskScheduleDomain.isoToDateKey(input.startDate) : null;
    const dueKey = input.dueDate ? TaskScheduleDomain.isoToDateKey(input.dueDate) : null;

    if (input.startDate && !startKey) {
      errors.startDate = TASK_SCHEDULE_COPY.invalidDate;
    }

    if (input.dueDate && !dueKey) {
      errors.dueDate = TASK_SCHEDULE_COPY.invalidDate;
    }

    if (startKey && dueKey && dueKey < startKey) {
      errors.dueDate = TASK_SCHEDULE_COPY.dueBeforeStart;
    }

    return {
      isValid: Object.keys(errors).length === 0,
      errors,
    };
  }
}

export const taskScheduleValidator = new TaskScheduleValidator();
