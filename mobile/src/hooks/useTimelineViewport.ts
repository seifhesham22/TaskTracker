import { useState } from 'react';

import {
  alignFirst,
  chartRange,
  formatDayRange,
  formatMonthRange,
  initialFirstDay,
  pxPerDay,
  stepDays,
  todayNumber,
  visibleDayCount,
  type TimelineScale,
  type TimelineTask,
} from '../domain/timeline';

/**
 * US-21: which part of the timeline is in view. Previous, Next, Today and swiping move the view;
 * the scale changes how days are grouped. None of it touches a task's dates.
 *
 * `first` is the first day in view; the chart scrolls to it when it moves (a button, a new scale)
 * or when the drawn range grows, but not while the user is swiping it there. Mount it once the
 * schedule is loaded: where it opens depends on the saved dates.
 */
export function useTimelineViewport(rows: TimelineTask[], now?: Date) {
  const today = todayNumber(now);
  const [scale, setScaleState] = useState<TimelineScale>('days');
  const [width, setWidth] = useState<number | null>(null);
  const visibleDays = visibleDayCount(scale, width);
  // Opens on today's week, or on the first saved dates when nothing is planned around today. Set
  // once: a refresh with new dates keeps the view where it is.
  const [start, setFirst] = useState<number>(() => initialFirstDay(rows, today));
  const [scrollKey, setScrollKey] = useState(0);
  const range = chartRange(rows, today, start, visibleDays, scale);
  const last = start + visibleDays - 1;
  const px = pxPerDay(scale);

  const moveTo = (day: number) => {
    setFirst(alignFirst(day, scale));
    setScrollKey((k) => k + 1);
  };

  const previous = () => moveTo(start - stepDays(scale, visibleDays));
  const next = () => moveTo(start + stepDays(scale, visibleDays));
  const goToday = () => moveTo(today);

  const setScale = (nextScale: TimelineScale) => {
    if (nextScale === scale) return;
    setScaleState(nextScale);
    setFirst(alignFirst(start, nextScale));
    setScrollKey((k) => k + 1);
  };

  /** The user swiped the date area: the view is where they left it, in whole columns. */
  const onScrolled = (offsetX: number) => {
    const column = scale === 'days' ? 1 : 7;
    const day = range[0] + Math.round(offsetX / px / column) * column;
    if (day === start) return;
    setFirst(day);
    // The drawn range grows a week past the view; scroll back to where the user is if it did.
    const grown = chartRange(rows, today, day, visibleDays, scale);
    if (grown[0] !== range[0]) setScrollKey((k) => k + 1);
  };

  // Weeks are named by the months their Mondays fall in, as the column labels are.
  const label = scale === 'days' ? formatDayRange(start, last) : formatMonthRange(start, last - 6);

  return {
    scale,
    setScale,
    today,
    first: start,
    last,
    visibleDays,
    range,
    px,
    label,
    previous,
    next,
    goToday,
    /** Brings a task's first saved day into view. */
    showDay: moveTo,
    onScrolled,
    scrollKey,
    /** Where the date area should be scrolled to for `first`. */
    offsetX: (start - range[0]) * px,
    setWidth,
  };
}

export type TimelineViewport = ReturnType<typeof useTimelineViewport>;
