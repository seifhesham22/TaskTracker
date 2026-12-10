import { ConfigurationError } from '../api/client';
import { NetworkError } from '../api/graphql';
import type { ProjectScheduleNode, ScheduleTaskNode } from '../api/schedule';
import { isValidDateKey } from './editTask';
import { isoToDateKey, toDateKey } from './format';
import type { ColumnCategory } from './models';

/**
 * US-21: the project timeline (Gantt chart) of the mobile app. Everything here only reads and
 * places the backend's saved dates: no date is ever calculated, moved or guessed. The day numbers
 * and pixel positions are for drawing only.
 *
 * Dates are calendar days (docs/api/task-dates.md): the backend sends midnight UTC, so a date is
 * read as its first 10 characters (`isoToDateKey`, shared with US-19) and day arithmetic uses UTC
 * only, never the phone's time zone.
 */

// Wording from the designer's “Mobile Gantt timeline” handoff.
export const TIMELINE_TITLE = 'Project timeline';
export const LOADING_TIMELINE = 'Loading saved dates and dependencies…';
export const TIMELINE_LOAD_FAILED = 'Couldn’t load the timeline. Your task dates are unchanged.';
export const TIMELINE_REFRESH_FAILED = 'Couldn’t refresh the timeline. Showing the dates last loaded.';
export const TIMELINE_REFRESHED = 'Timeline refreshed from saved dates.';
export const NO_SCHEDULED_TASKS = 'No scheduled tasks yet. Tasks need planned dates to appear here.';
export const TIMELINE_LEGEND = 'Bars = saved planned dates · Arrows = finish-to-start links';
export const PARTIAL_LEGEND = '◆ Due date only · Dashed bar: start only';
export const NO_DUE_DATE = 'No due date';
export const BOTH_DATES_NOT_SET = 'Start date and due date: Not set';

export const undatedCountLabel = (count: number) =>
  `${count} ${count === 1 ? 'task has' : 'tasks have'} no planned dates yet.`;
export const viewUndatedLabel = (count: number) => `View undated tasks (${count})`;
export const swipeHint = (scale: TimelineScale) =>
  `Swipe the date area to explore more ${scale === 'days' ? 'days' : 'weeks'}.`;
export const undatedLinksNote = (count: number) =>
  `${count} ${count === 1 ? 'link involves a task' : 'links involve tasks'} without dates. Open a task to see its links.`;

export type TimelineScale = 'days' | 'weeks';
export const SCALE_LABELS: Record<TimelineScale, string> = { days: 'Days', weeks: 'Weeks' };

/** What a task's saved dates allow drawing (the table of docs/api/task-dates.md). */
export type DateKind = 'both' | 'dueOnly' | 'startOnly' | 'none';

export interface TimelineTask {
  id: string;
  readableId: string;
  title: string;
  status: ColumnCategory;
  boardId: string;
  parentTaskId: string | null;
  /** The saved days, as `YYYY-MM-DD`, or null when not set. */
  startDate: string | null;
  dueDate: string | null;
  assignees: string[];
}

export interface TimelineLink {
  /** Must be done first: the arrow starts here. */
  blockingTaskId: string;
  /** Waits for it: the arrow ends here. */
  blockedTaskId: string;
}

export interface ProjectTimeline {
  projectId: string;
  /** Backlog order, as the backend sent them. */
  tasks: TimelineTask[];
  dependencies: TimelineLink[];
}

/** A saved date as its calendar day; a value that isn't one is left unset rather than guessed. */
function dayKeyOf(iso: string | null): string | null {
  if (!iso) return null;
  const key = isoToDateKey(iso);
  return isValidDateKey(key) ? key : null;
}

const toTask = (node: ScheduleTaskNode): TimelineTask => ({
  id: node.id,
  readableId: node.readableId,
  title: node.title,
  status: node.status,
  boardId: node.boardId,
  parentTaskId: node.parentTaskId,
  startDate: dayKeyOf(node.startDate),
  dueDate: dayKeyOf(node.dueDate),
  assignees: node.assignees.map((a) => a.userName),
});

/** The backend's answer as the screen uses it. Every task and link is kept, in the backend's order. */
export function toProjectTimeline(node: ProjectScheduleNode): ProjectTimeline {
  const tasks = node.tasks.map(toTask);
  const ids = new Set(tasks.map((t) => t.id));
  return {
    projectId: node.projectId,
    tasks,
    // The backend only lists links between listed tasks; anything else couldn't be drawn anyway.
    dependencies: node.dependencies
      .filter((d) => ids.has(d.blockingTaskId) && ids.has(d.blockedTaskId))
      .map((d) => ({ blockingTaskId: d.blockingTaskId, blockedTaskId: d.blockedTaskId })),
  };
}

export function dateKind(task: Pick<TimelineTask, 'startDate' | 'dueDate'>): DateKind {
  if (task.startDate && task.dueDate) return 'both';
  if (task.dueDate) return 'dueOnly';
  if (task.startDate) return 'startOnly';
  return 'none';
}

// --- Calendar days as numbers (days since 1970-01-01, UTC): for placing things only. ---

const DAY_MS = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function dayNumber(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}

const utc = (day: number) => new Date(day * DAY_MS);

export const dayKey = (day: number) => utc(day).toISOString().slice(0, 10);

/** The Monday of the day's week: weeks start on Monday (designer's handoff). */
export const mondayOf = (day: number) => day - ((utc(day).getUTCDay() + 6) % 7);

/** Today in the phone's calendar, as a day number: “today” is the user's own day. */
export const todayNumber = (now: Date = new Date()) => dayNumber(toDateKey(now));

export const dayOfMonth = (day: number) => utc(day).getUTCDate();

/** “7 Dec” */
export const shortDay = (day: number) => `${utc(day).getUTCDate()} ${MONTHS[utc(day).getUTCMonth()]}`;

/** “5–11 Dec 2026”, “28 Nov – 4 Dec 2026”, “28 Dec 2026 – 3 Jan 2027”. */
export function formatDayRange(first: number, last: number): string {
  const a = utc(first);
  const b = utc(last);
  const yearB = b.getUTCFullYear();
  if (first === last) return `${shortDay(first)} ${yearB}`;
  if (a.getUTCFullYear() !== yearB) return `${shortDay(first)} ${a.getUTCFullYear()} – ${shortDay(last)} ${yearB}`;
  if (a.getUTCMonth() !== b.getUTCMonth()) return `${shortDay(first)} – ${shortDay(last)} ${yearB}`;
  return `${a.getUTCDate()}–${b.getUTCDate()} ${MONTHS[b.getUTCMonth()]} ${yearB}`;
}

/** “December 2026”, or “December 2026 – January 2027” across months. */
export function formatMonthRange(first: number, last: number): string {
  const a = utc(first);
  const b = utc(last);
  const name = (d: Date) => `${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  return name(a) === name(b) ? name(a) : `${name(a)} – ${name(b)}`;
}

/** The dates of a task in a few words, e.g. “7–8 Dec”, “Due 11 Dec”, “Start 9 Dec”. */
export function shortDates(task: Pick<TimelineTask, 'startDate' | 'dueDate'>): string {
  const kind = dateKind(task);
  if (kind === 'none') return 'No dates';
  if (kind === 'dueOnly') return `Due ${shortDay(dayNumber(task.dueDate!))}`;
  if (kind === 'startOnly') return `Start ${shortDay(dayNumber(task.startDate!))}`;
  const [first, last] = taskSpan(task)!;
  if (first === last) return shortDay(first);
  const a = utc(first);
  const b = utc(last);
  return a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear()
    ? `${a.getUTCDate()}–${shortDay(last)}`
    : `${shortDay(first)} – ${shortDay(last)}`;
}

/** The dates in words for screen readers: both days count. */
export function spokenDates(task: Pick<TimelineTask, 'startDate' | 'dueDate'>): string {
  const kind = dateKind(task);
  if (kind === 'none') return 'no planned dates';
  if (kind === 'dueOnly') return `due ${shortDay(dayNumber(task.dueDate!))}, no start date`;
  if (kind === 'startOnly') return `starts ${shortDay(dayNumber(task.startDate!))}, no due date`;
  const [first, last] = taskSpan(task)!;
  return first === last ? `${shortDay(first)}, one day` : `${shortDay(first)} to ${shortDay(last)}`;
}

/**
 * The saved days a task covers on the chart, both ends included: start to due, or the one saved
 * day. Null for an undated task, which is never drawn.
 */
export function taskSpan(task: Pick<TimelineTask, 'startDate' | 'dueDate'>): [number, number] | null {
  const start = task.startDate ? dayNumber(task.startDate) : null;
  const due = task.dueDate ? dayNumber(task.dueDate) : null;
  if (start !== null && due !== null) return start <= due ? [start, due] : [due, start];
  const only = start ?? due;
  return only === null ? null : [only, only];
}

export const STATUS_LABELS: Record<ColumnCategory, string> = {
  BACKLOG: 'Backlog',
  TO_DO: 'To do',
  IN_PROGRESS: 'In progress',
  DONE: 'Done',
  CANCELLED: 'Cancelled',
};

export const isClosed = (status: ColumnCategory) => status === 'DONE' || status === 'CANCELLED';

/**
 * The chart's rows: every task with at least one saved date, ordered by its first saved day, then
 * by the backend's (backlog) order. Undated tasks are listed apart, in backlog order.
 */
export function timelineRows(timeline: ProjectTimeline): { dated: TimelineTask[]; undated: TimelineTask[] } {
  const order = new Map(timeline.tasks.map((t, i) => [t.id, i]));
  const dated = timeline.tasks
    .filter((t) => dateKind(t) !== 'none')
    .sort((a, b) => taskSpan(a)![0] - taskSpan(b)![0] || order.get(a.id)! - order.get(b.id)!);
  const undated = timeline.tasks.filter((t) => dateKind(t) === 'none');
  return { dated, undated };
}

export interface TaskLinks {
  /** Tasks that must be done before this one. */
  blockedBy: TimelineTask[];
  /** Tasks that wait for this one. */
  blocks: TimelineTask[];
}

/** One task's links, read from the backend's flat list in its direction (blocking → blocked). */
export function linksOf(timeline: ProjectTimeline, taskId: string): TaskLinks {
  const byId = new Map(timeline.tasks.map((t) => [t.id, t]));
  const blockedBy: TimelineTask[] = [];
  const blocks: TimelineTask[] = [];
  for (const d of timeline.dependencies) {
    if (d.blockedTaskId === taskId) blockedBy.push(byId.get(d.blockingTaskId)!);
    if (d.blockingTaskId === taskId) blocks.push(byId.get(d.blockedTaskId)!);
  }
  return { blockedBy, blocks };
}

/** Links that can't be drawn as arrows because one of their tasks has no saved date. */
export function undatedLinks(timeline: ProjectTimeline): TimelineLink[] {
  const byId = new Map(timeline.tasks.map((t) => [t.id, t]));
  return timeline.dependencies.filter(
    (d) => dateKind(byId.get(d.blockingTaskId)!) === 'none' || dateKind(byId.get(d.blockedTaskId)!) === 'none',
  );
}

export const taskById = (timeline: ProjectTimeline, id: string) => timeline.tasks.find((t) => t.id === id) ?? null;

/** Whether two answers show the same thing, to tell the user only when a refresh changed it. */
export function sameTimeline(a: ProjectTimeline, b: ProjectTimeline): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

// --- The chart's geometry: pixels for drawing, from the saved days only. ---

/** Column widths: one day in the Days scale, one week (Monday to Sunday) in the Weeks scale. */
export const DAY_COLUMN = 36;
export const WEEK_COLUMN = 70;
export const ROW_HEIGHT = 56;
export const HEADER_HEIGHT = 28;
export const LABEL_COLUMN = 92;

export const pxPerDay = (scale: TimelineScale) => (scale === 'days' ? DAY_COLUMN : WEEK_COLUMN / 7);

/** How far Previous and Next move: a week of days, or the visible weeks. */
export function stepDays(scale: TimelineScale, visibleDays: number): number {
  return scale === 'days' ? Math.max(1, Math.min(7, visibleDays)) : Math.max(7, Math.floor(visibleDays / 7) * 7);
}

/** How many whole days fit in the date area. */
export function visibleDayCount(scale: TimelineScale, width: number | null): number {
  if (!width) return scale === 'days' ? 7 : 28;
  return scale === 'days' ? Math.max(1, Math.floor(width / DAY_COLUMN)) : Math.max(1, Math.floor(width / WEEK_COLUMN)) * 7;
}

/** The days the chart draws: every saved day, today, and the viewport, with a week to spare. */
export function chartRange(
  rows: TimelineTask[],
  today: number,
  first: number,
  visibleDays: number,
  scale: TimelineScale,
): [number, number] {
  let start = Math.min(today, first) - 7;
  let end = Math.max(today, first + visibleDays) + 7;
  for (const task of rows) {
    const span = taskSpan(task);
    if (!span) continue;
    start = Math.min(start, span[0] - 7);
    end = Math.max(end, span[1] + 7);
  }
  if (scale === 'weeks') {
    start = mondayOf(start);
    end = mondayOf(end) + 6;
  }
  return [start, end];
}

/**
 * Where the timeline opens: today's week when some saved dates fall in it, otherwise the first
 * saved day, so the chart never opens on an empty stretch while work is planned elsewhere.
 */
export function initialFirstDay(rows: TimelineTask[], today: number, visibleDays = 7): number {
  const spans = rows.map(taskSpan).filter((s): s is [number, number] => !!s);
  if (spans.length === 0 || spans.some(([a, b]) => a <= today + visibleDays - 1 && b >= today)) return today;
  const firstSaved = Math.min(...spans.map(([a]) => a));
  const future = spans.filter(([a]) => a > today);
  return future.length ? Math.min(...future.map(([a]) => a)) : firstSaved;
}

/** The first day the viewport shows on this scale: weeks start on Monday. */
export const alignFirst = (day: number, scale: TimelineScale) => (scale === 'weeks' ? mondayOf(day) : day);

export interface Point {
  x: number;
  y: number;
}

/**
 * The arrow from a blocking task to a blocked one: out of the end of the first, into the start of
 * the second. When the second starts too early to go straight, the line goes round between the rows.
 * Only horizontal and vertical steps, so it is drawn with plain views (no canvas the size of the chart).
 */
export function linkPoints(from: Point, to: Point, rowHeight = ROW_HEIGHT): Point[] {
  const gap = 6;
  if (to.x >= from.x + gap * 2) {
    return [from, { x: from.x + gap, y: from.y }, { x: from.x + gap, y: to.y }, to];
  }
  const between = to.y > from.y ? to.y - rowHeight / 2 : to.y + rowHeight / 2;
  return [
    from,
    { x: from.x + gap, y: from.y },
    { x: from.x + gap, y: between },
    { x: to.x - gap, y: between },
    { x: to.x - gap, y: to.y },
    to,
  ];
}

/** The same route as an SVG-style path, e.g. “M100 28 H106 V140 H112”: for tests and QA notes. */
export function linkPath(from: Point, to: Point, rowHeight = ROW_HEIGHT): string {
  const points = linkPoints(from, to, rowHeight);
  return points
    .map((p, i) => {
      if (i === 0) return `M${p.x} ${p.y}`;
      return p.y === points[i - 1].y ? `H${p.x}` : `V${p.y}`;
    })
    .join(' ');
}

/** The reason the timeline couldn't be read, in words for the user. */
export function timelineErrorMessage(error: unknown): string {
  if (error instanceof ConfigurationError) return error.message;
  if (error instanceof NetworkError) return `${TIMELINE_LOAD_FAILED} Check your connection and try again.`;
  return TIMELINE_LOAD_FAILED;
}
