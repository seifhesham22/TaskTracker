import { ColumnCategory } from '../../domain/models';
import { TaskScheduleDomain } from '../../domain/taskSchedule';

export interface DueDateLabelProps {
  readonly dueDate?: string | null;
  readonly status: ColumnCategory;
}

export function DueDateLabel({ dueDate, status }: DueDateLabelProps) {
  const dateKey = TaskScheduleDomain.isoToDateKey(dueDate);
  if (!dateKey) {
    return null;
  }

  const [y, m, d] = dateKey.split('-').map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d));
  const isOverdue = TaskScheduleDomain.isTaskOverdue(dueDate, status);
  const formattedDate = utcDate.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });

  if (isOverdue) {
    return (
      <span className="date danger">
        <img src="/assets/d8aa6.svg" alt="" width="14" height="14" />
        <span>Overdue · {formattedDate}</span>
      </span>
    );
  }

  return (
    <span className="date">
      <img src="/assets/cd078.svg" alt="" width="14" height="14" />
      <span>{formattedDate}</span>
    </span>
  );
}
