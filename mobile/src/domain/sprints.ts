import type { SprintTask } from '../api/sprints';

export const validateSprintName = (value: string): string | null => {
  const name = value.trim();
  if (!name) return 'Enter a sprint name.';
  if (name.length > 100) return 'Sprint names can be up to 100 characters.';
  return null;
};

export const validateSprintDuration = (value: string): string | null => {
  if (!/^\d+$/.test(value.trim())) return 'Enter a whole number from 1 to 30.';
  const duration = Number(value.trim());
  return Number.isInteger(duration) && duration >= 1 && duration <= 30
    ? null
    : 'Enter a whole number from 1 to 30.';
};

export function sprintDateLabel(value: string | null): string | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return null;
  const [, year, month, day] = match;
  const monthName = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(month) - 1];
  if (!monthName || Number(day) < 1 || Number(day) > 31) return null;
  return `${Number(day)} ${monthName} ${year}`;
}

/** Reads the ISO calendar date directly; Date parsing in the device zone can shift it by one day. */
export function sprintDateRange(startDate: string | null, endDate: string | null): string | null {
  if (!startDate || !endDate) return null;
  const start = sprintDateLabel(startDate);
  const end = sprintDateLabel(endDate);
  if (!start || !end) return null;
  const startMatch = /^(\d+) ([A-Z][a-z]{2}) (\d{4})$/.exec(start);
  const endMatch = /^(\d+) ([A-Z][a-z]{2}) (\d{4})$/.exec(end);
  if (!startMatch || !endMatch) return `${start} – ${end}`;
  if (startMatch[2] === endMatch[2] && startMatch[3] === endMatch[3]) {
    return `${startMatch[1]}–${endMatch[1]} ${endMatch[2]} ${endMatch[3]}`;
  }
  if (startMatch[3] === endMatch[3]) return `${startMatch[1]} ${startMatch[2]} – ${end}`;
  return `${start} – ${end}`;
}

export function sprintDurationLabel(durationDays: number): string {
  const weeks = durationDays / 7;
  return Number.isInteger(weeks)
    ? `${durationDays} days · ${weeks} ${weeks === 1 ? 'week' : 'weeks'}`
    : `${durationDays} days`;
}

export function sprintCompletionCounts(tasks: readonly SprintTask[]) {
  const finished = tasks.filter((task) => task.column.category === 'DONE').length;
  return { finished, unfinished: tasks.length - finished };
}

export function taskStatusLabel(status: string): string {
  switch (status) {
    case 'BACKLOG': return 'Backlog';
    case 'TO_DO': return 'To do';
    case 'IN_PROGRESS': return 'In progress';
    case 'DONE': return 'Done';
    case 'CANCELLED': return 'Cancelled';
    default: return status.replaceAll('_', ' ').toLowerCase();
  }
}
