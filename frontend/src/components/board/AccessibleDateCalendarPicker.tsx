import { useMemo, useState } from 'react';
import {
  CALENDAR_WEEKDAY_HEADERS,
  TASK_SCHEDULE_COPY,
  TaskScheduleDomain,
} from '../../domain/taskSchedule';
import './AccessibleDateCalendarPicker.css';

export interface AccessibleDateCalendarPickerProps {
  readonly mode: 'start' | 'due';
  readonly taskLabel: string;
  readonly initialDateKey: string | null;
  readonly fallbackDateKey?: string | null;
  readonly onConfirm: (dateKey: string | null) => void;
  readonly onCancel: () => void;
}

function resolveInitialMonth(
  primaryKey: string | null,
  fallbackKey?: string | null
): { year: number; monthIndex: number } {
  const seedKey =
    (primaryKey && TaskScheduleDomain.isoToDateKey(primaryKey)) ||
    (fallbackKey && TaskScheduleDomain.isoToDateKey(fallbackKey));
  if (seedKey) {
    const [y, m] = seedKey.split('-').map(Number);
    return { year: y, monthIndex: m - 1 };
  }
  const now = new Date();
  return { year: now.getFullYear(), monthIndex: now.getMonth() };
}

export function AccessibleDateCalendarPicker({
  mode,
  taskLabel,
  initialDateKey,
  fallbackDateKey,
  onConfirm,
  onCancel,
}: AccessibleDateCalendarPickerProps) {
  const initialMonth = resolveInitialMonth(initialDateKey, fallbackDateKey);
  const [viewYear, setViewYear] = useState(initialMonth.year);
  const [viewMonthIndex, setViewMonthIndex] = useState(initialMonth.monthIndex);
  const [selectedKey, setSelectedKey] = useState<string | null>(initialDateKey);

  const cells = useMemo(
    () => TaskScheduleDomain.buildMonthCalendarGrid(viewYear, viewMonthIndex),
    [viewYear, viewMonthIndex]
  );

  const headingText =
    mode === 'start'
      ? TASK_SCHEDULE_COPY.chooseStartTitle
      : TASK_SCHEDULE_COPY.chooseDueTitle;

  const monthHeading = TaskScheduleDomain.formatMonthYearHeading(
    viewYear,
    viewMonthIndex
  );

  const handlePrevMonth = () => {
    if (viewMonthIndex === 0) {
      setViewYear((y) => y - 1);
      setViewMonthIndex(11);
    } else {
      setViewMonthIndex((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonthIndex === 11) {
      setViewYear((y) => y + 1);
      setViewMonthIndex(0);
    } else {
      setViewMonthIndex((m) => m + 1);
    }
  };

  const handleGridKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    dateKey: string
  ) => {
    const deltaByKey: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
    };
    const delta = deltaByKey[e.key];
    if (!delta) return;

    e.preventDefault();
    const [y, m, d] = dateKey.split('-').map(Number);
    const nextUtc = new Date(Date.UTC(y, m - 1, d + delta));
    const nextYear = nextUtc.getUTCFullYear();
    const nextMonth = nextUtc.getUTCMonth();
    const nextKey = `${nextYear}-${String(nextMonth + 1).padStart(2, '0')}-${String(nextUtc.getUTCDate()).padStart(2, '0')}`;
    setViewYear(nextYear);
    setViewMonthIndex(nextMonth);
    setSelectedKey(nextKey);
  };

  return (
    <div className="date-picker-shell" data-testid="schedule-date-picker">
      <div className="date-picker-header">
        <h3 id="task-schedule-heading" className="schedule-modal-title">
          {headingText}
        </h3>
        <p className="schedule-modal-subtitle">{taskLabel}</p>
      </div>

      <div className="date-picker-card">
        <div className="date-picker-nav">
          <button
            type="button"
            className="date-picker-nav-btn"
            aria-label="Previous month"
            data-testid="calendar-prev-month-btn"
            onClick={handlePrevMonth}
          >
            ‹
          </button>
          <span
            className="date-picker-month-label"
            aria-live="polite"
            data-testid="calendar-month-label"
          >
            {monthHeading}
          </span>
          <button
            type="button"
            className="date-picker-nav-btn"
            aria-label="Next month"
            data-testid="calendar-next-month-btn"
            onClick={handleNextMonth}
          >
            ›
          </button>
        </div>

        <div className="date-picker-grid" role="grid" aria-label={monthHeading}>
          <div className="date-picker-weekdays" role="row">
            {CALENDAR_WEEKDAY_HEADERS.map((wd) => (
              <span
                key={wd}
                className="date-picker-weekday"
                role="columnheader"
              >
                {wd}
              </span>
            ))}
          </div>

          <div className="date-picker-days" role="rowgroup">
            {cells.map((cell, index) => {
              if (!cell) {
                return (
                  <span
                    key={`empty-${index}`}
                    className="date-picker-empty"
                    aria-hidden="true"
                  />
                );
              }
              const isSelected = selectedKey === cell.dateKey;
              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  className={`date-picker-day ${isSelected ? 'is-selected' : ''}`}
                  aria-label={cell.ariaLabel}
                  aria-pressed={isSelected}
                  data-testid={`calendar-day-${cell.dateKey}`}
                  onClick={() => setSelectedKey(cell.dateKey)}
                  onKeyDown={(e) => handleGridKeyDown(e, cell.dateKey)}
                >
                  {cell.dayNumber}
                </button>
              );
            })}
          </div>
        </div>

        <p
          className="date-picker-selected-caption"
          aria-live="polite"
          data-testid="calendar-selected-caption"
        >
          {TaskScheduleDomain.formatCalendarSelectedDate(selectedKey)}
        </p>

        <button
          type="button"
          className="schedule-btn-secondary"
          data-testid="calendar-clear-date-btn"
          onClick={() => setSelectedKey(null)}
        >
          {TASK_SCHEDULE_COPY.clearDate}
        </button>
      </div>

      <div className="schedule-modal-actions">
        <button
          type="button"
          className="schedule-btn-primary"
          data-testid="calendar-confirm-btn"
          onClick={() => onConfirm(selectedKey)}
        >
          {TaskScheduleDomain.formatUseDateLabel(selectedKey)}
        </button>
        <button
          type="button"
          className="schedule-btn-secondary"
          data-testid="calendar-cancel-btn"
          onClick={onCancel}
        >
          {TASK_SCHEDULE_COPY.cancel}
        </button>
      </div>
    </div>
  );
}
