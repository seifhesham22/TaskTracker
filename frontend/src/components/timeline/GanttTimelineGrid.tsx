import {
  GANTT_TIMELINE_COPY,
  type GanttColumn,
  type GanttDependencyArrow,
  type GanttScale,
  type GanttTaskRow,
} from '../../domain/ganttTimeline';
import './GanttTimeline.css';

const ROW_HEIGHT_PX = 56;
const SVG_WIDTH = 1000;

export interface GanttTimelineGridProps {
  readonly columns: readonly GanttColumn[];
  readonly rows: readonly GanttTaskRow[];
  readonly arrows: readonly GanttDependencyArrow[];
  readonly scale: GanttScale;
  readonly isCompactViewport: boolean;
  readonly selectedTaskId: string | null;
  readonly onSelectTask: (taskId: string) => void;
  readonly onFocusTaskDate: (dateKey: string) => void;
}

function buildArrowPath(arrow: GanttDependencyArrow): string {
  const fromX = (arrow.fromXPct / 100) * SVG_WIDTH;
  const toX = (arrow.toXPct / 100) * SVG_WIDTH;
  const fromY = arrow.fromRowIndex * ROW_HEIGHT_PX + ROW_HEIGHT_PX / 2;
  const toY = arrow.toRowIndex * ROW_HEIGHT_PX + ROW_HEIGHT_PX / 2;

  if (toX - fromX >= 18) {
    const midX = (fromX + toX) / 2;
    return `M ${fromX} ${fromY} L ${midX} ${fromY} L ${midX} ${toY} L ${toX} ${toY}`;
  }

  // Stepped S-curve route when tasks overlap or meet tightly at the boundary
  const stepRightX = Math.min(fromX + 16, SVG_WIDTH - 4);
  const stepLeftX = Math.max(toX - 16, 4);
  const midY = fromY < toY ? fromY + ROW_HEIGHT_PX / 2 : fromY - ROW_HEIGHT_PX / 2;
  return `M ${fromX} ${fromY} L ${stepRightX} ${fromY} L ${stepRightX} ${midY} L ${stepLeftX} ${midY} L ${stepLeftX} ${toY} L ${toX} ${toY}`;
}

export function GanttTimelineGrid({
  columns,
  rows,
  arrows,
  scale,
  isCompactViewport,
  selectedTaskId,
  onSelectTask,
  onFocusTaskDate,
}: GanttTimelineGridProps) {
  const totalHeight = Math.max(rows.length * ROW_HEIGHT_PX, ROW_HEIGHT_PX);
  const colMinWidthPx =
    scale === 'weeks' ? (isCompactViewport ? 72 : 112) : isCompactViewport ? 38 : 44;
  const trackMinWidth = columns.length * colMinWidthPx;

  return (
    <div className="gantt-grid-wrapper" data-testid="gantt-timeline-grid">
      <div className="gantt-grid-container">
        {/* Sticky Left Task Label Column */}
        <div className="gantt-label-column" role="region" aria-label="Scheduled tasks">
          <div className="gantt-label-header">Task</div>
          <div className="gantt-label-rows">
            {rows.map((row) => {
              const isSelected = selectedTaskId === row.task.id;
              return (
                <button
                  key={row.task.id}
                  type="button"
                  className={`gantt-label-row-btn${isSelected ? ' gantt-label-row-btn--selected' : ''}`}
                  data-testid={`gantt-task-row-${row.task.id}`}
                  onClick={() => onSelectTask(row.task.id)}
                  aria-label={`${row.task.readableId} ${row.task.title}, ${row.scheduled.dateRangeLabel}`}
                >
                  <span className="gantt-label-code">{row.task.readableId}</span>
                  <span className="gantt-label-title">{row.task.title}</span>
                  <span className="gantt-label-dates">
                    {row.scheduled.dateRangeLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Date Track Canvas */}
        <div
          className="gantt-scroll-viewport"
          tabIndex={0}
          aria-label="Timeline date canvas"
          data-testid="gantt-scroll-viewport"
        >
          <div
            className="gantt-track-canvas"
            style={{ minWidth: `${trackMinWidth}px` }}
          >
            {/* Date Columns Header */}
            <div
              className="gantt-columns-header"
              style={{
                gridTemplateColumns: `repeat(${columns.length}, minmax(${colMinWidthPx}px, 1fr))`,
              }}
            >
              {columns.map((col) => (
                <div
                  key={col.key}
                  className={`gantt-col-cell${col.isToday ? ' gantt-col-cell--today' : ''}`}
                  aria-label={col.ariaLabel}
                  data-testid={`gantt-col-${col.key}`}
                >
                  <span className="gantt-col-secondary">{col.secondaryLabel}</span>
                  <span className="gantt-col-primary">{col.label}</span>
                </div>
              ))}
            </div>

            {/* Bars + Vertical Day Grid + Dependency Arrows */}
            <div
              className="gantt-bars-stage"
              style={{ height: `${totalHeight}px` }}
            >
              <div
                className="gantt-vertical-grid"
                aria-hidden="true"
                style={{
                  gridTemplateColumns: `repeat(${columns.length}, minmax(${colMinWidthPx}px, 1fr))`,
                }}
              >
                {columns.map((col) => (
                  <div
                    key={col.key}
                    className={`gantt-vertical-line${col.isToday ? ' gantt-vertical-line--today' : ''}`}
                  />
                ))}
              </div>

              {arrows.length > 0 && (
                <svg
                  className="gantt-arrows-layer"
                  viewBox={`0 0 ${SVG_WIDTH} ${totalHeight}`}
                  preserveAspectRatio="none"
                  aria-label="Finish-to-start dependencies"
                  data-testid="gantt-dependencies-svg"
                >
                  <defs>
                    <marker
                      id="gantt-dependency-arrowhead"
                      viewBox="0 0 10 10"
                      refX="8"
                      refY="5"
                      markerWidth="6"
                      markerHeight="6"
                      orient="auto"
                    >
                      <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#525252" />
                    </marker>
                  </defs>
                  {arrows.map((arrow) => (
                    <path
                      key={arrow.id}
                      d={buildArrowPath(arrow)}
                      className="gantt-dependency-path"
                      fill="none"
                      stroke="#525252"
                      strokeWidth="1.75"
                      vectorEffect="non-scaling-stroke"
                      markerEnd="url(#gantt-dependency-arrowhead)"
                      aria-label={arrow.label}
                      data-testid={`gantt-arrow-${arrow.blockingTaskId}-${arrow.blockedTaskId}`}
                    >
                      <title>{arrow.label}</title>
                    </path>
                  ))}
                </svg>
              )}

              <div className="gantt-rows-layer">
                {rows.map((row) => {
                  const isSelected = selectedTaskId === row.task.id;
                  const depSummary =
                    row.prerequisiteCount > 0
                      ? `, blocked by ${row.prerequisiteCount} task${row.prerequisiteCount === 1 ? '' : 's'}`
                      : '';

                  return (
                    <div
                      key={row.task.id}
                      className="gantt-track-row"
                      style={{ height: `${ROW_HEIGHT_PX}px` }}
                    >
                      {row.isVisibleInWindow ? (
                        <button
                          type="button"
                          className={`gantt-bar gantt-bar--${row.scheduled.tone}${
                            row.scheduled.isPartialDate ? ' gantt-bar--partial' : ''
                          }${row.clippedLeft ? ' gantt-bar--clipped-left' : ''}${
                            row.clippedRight ? ' gantt-bar--clipped-right' : ''
                          }${isSelected ? ' gantt-bar--selected' : ''}`}
                          style={{
                            left: `${row.barLeftPct}%`,
                            width: `${row.barWidthPct}%`,
                          }}
                          data-testid={`gantt-bar-${row.task.id}`}
                          onClick={() => onSelectTask(row.task.id)}
                          aria-label={`${row.task.readableId}: ${row.task.title}, ${row.scheduled.dateRangeLabel}${depSummary}`}
                          title={`${row.task.readableId} · ${row.task.title} (${row.scheduled.dateRangeLabel})`}
                        >
                          <span className="gantt-bar-text">
                            {row.task.readableId} · {row.task.title}
                          </span>
                          {row.scheduled.isPartialDate && (
                            <span className="gantt-bar-badge">
                              {row.scheduled.dateKind === 'start_only'
                                ? 'Start'
                                : 'Due'}
                            </span>
                          )}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="gantt-offscreen-pill"
                          data-testid={`gantt-offscreen-${row.task.id}`}
                          onClick={() => onFocusTaskDate(row.scheduled.startKey)}
                        >
                          Jump to {row.scheduled.dateRangeLabel}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      {isCompactViewport && (
        <p className="gantt-swipe-helper" data-testid="gantt-swipe-helper">
          {GANTT_TIMELINE_COPY.mobileSwipeHelper}
        </p>
      )}
    </div>
  );
}
