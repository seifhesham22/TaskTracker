import { GANTT_TIMELINE_COPY } from '../../domain/ganttTimeline';

export interface GanttTimelineSkeletonProps {
  readonly projectName: string;
}

export function GanttTimelineSkeleton({
  projectName,
}: GanttTimelineSkeletonProps) {
  return (
    <div
      className="gantt-skeleton"
      role="status"
      aria-busy="true"
      aria-label={GANTT_TIMELINE_COPY.loading}
      data-testid="gantt-loading-state"
    >
      <header className="gantt-card-header">
        <div className="gantt-header-titles">
          <h1 className="gantt-title">{GANTT_TIMELINE_COPY.title}</h1>
          <p className="gantt-subtitle">{projectName} · Planned schedule</p>
        </div>
      </header>

      <div className="gantt-status-info" data-testid="gantt-loading-banner">
        <span className="gantt-status-dot" aria-hidden="true" />
        <span>{GANTT_TIMELINE_COPY.loading}</span>
      </div>

      <div className="gantt-skeleton-rows" aria-hidden="true">
        <div className="gantt-skeleton-row">
          <span className="gantt-skeleton-label" />
          <span className="gantt-skeleton-bar gantt-skeleton-bar--wide" />
        </div>
        <div className="gantt-skeleton-row">
          <span className="gantt-skeleton-label" />
          <span className="gantt-skeleton-bar gantt-skeleton-bar--mid" />
        </div>
        <div className="gantt-skeleton-row">
          <span className="gantt-skeleton-label" />
          <span className="gantt-skeleton-bar gantt-skeleton-bar--short" />
        </div>
        <div className="gantt-skeleton-row">
          <span className="gantt-skeleton-label" />
          <span className="gantt-skeleton-bar gantt-skeleton-bar--mid" />
        </div>
      </div>
    </div>
  );
}
