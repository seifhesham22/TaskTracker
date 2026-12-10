import {
  GANTT_TIMELINE_COPY,
  GanttTimelineDomain,
} from '../../domain/ganttTimeline';
import type { TaskItem } from '../../domain/models';
import './GanttTimeline.css';

export interface GanttUndatedTasksViewProps {
  readonly projectName: string;
  readonly tasks: readonly TaskItem[];
  readonly onOpenTask: (task: TaskItem) => void;
  readonly onBack: () => void;
}

export function GanttUndatedTasksView({
  projectName,
  tasks,
  onOpenTask,
  onBack,
}: GanttUndatedTasksViewProps) {
  return (
    <section
      className="gantt-undated-view"
      aria-label="Undated tasks"
      data-testid="gantt-undated-view"
    >
      <header className="gantt-card-header">
        <div className="gantt-header-titles">
          <h1 className="gantt-title">{GANTT_TIMELINE_COPY.title}</h1>
          <p className="gantt-subtitle">
            {projectName} · {GANTT_TIMELINE_COPY.undatedTitleSuffix}
          </p>
        </div>
      </header>

      <div className="gantt-info-box" data-testid="gantt-undated-banner">
        {tasks.length === 0
          ? 'All tasks in this project already have planned dates.'
          : GanttTimelineDomain.formatUndatedBanner(tasks.length)}
      </div>

      {tasks.length > 0 && (
        <ul className="gantt-undated-list" data-testid="gantt-undated-list">
          {tasks.map((task) => (
            <li
              key={task.id}
              className="gantt-undated-card"
              data-testid={`gantt-undated-item-${task.id}`}
            >
              <div className="gantt-undated-card-info">
                <strong className="gantt-undated-item-title">
                  {task.readableId} · {task.title}
                </strong>
                <p className="gantt-undated-item-dates">
                  {GanttTimelineDomain.formatUndatedFieldSummary(task)}
                </p>
              </div>
              <button
                type="button"
                className="gantt-btn-secondary gantt-btn-sm"
                data-testid={`undated-open-task-btn-${task.id}`}
                onClick={() => onOpenTask(task)}
              >
                {GANTT_TIMELINE_COPY.openTask}
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="gantt-drilldown-actions">
        <button
          type="button"
          className="gantt-btn-secondary"
          data-testid="undated-back-btn"
          onClick={onBack}
        >
          {GANTT_TIMELINE_COPY.backToTimeline}
        </button>
      </div>
    </section>
  );
}
