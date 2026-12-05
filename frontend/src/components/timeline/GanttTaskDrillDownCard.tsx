import {
  GANTT_TIMELINE_COPY,
  type GanttPrerequisite,
} from '../../domain/ganttTimeline';
import type { TaskItem } from '../../domain/models';
import { TaskScheduleDomain } from '../../domain/taskSchedule';
import './GanttTimeline.css';

export interface GanttTaskDrillDownCardProps {
  readonly projectName: string;
  readonly task: TaskItem;
  readonly prerequisites: readonly GanttPrerequisite[];
  readonly onSelectPrerequisite: (taskId: string) => void;
  readonly onOpenTask: (task: TaskItem) => void;
  readonly onBack: () => void;
}

export function GanttTaskDrillDownCard({
  projectName,
  task,
  prerequisites,
  onSelectPrerequisite,
  onOpenTask,
  onBack,
}: GanttTaskDrillDownCardProps) {
  const startText = TaskScheduleDomain.formatScheduleShortDate(task.startDate);
  const dueText = TaskScheduleDomain.formatScheduleShortDate(task.dueDate);

  return (
    <section
      className="gantt-drilldown-card"
      aria-label={`Timeline details for ${task.title}`}
      data-testid="gantt-task-drilldown"
    >
      <header className="gantt-drilldown-header">
        <div className="gantt-header-titles">
          <h2 className="gantt-drilldown-title">{task.title}</h2>
          <p className="gantt-subtitle">
            {task.readableId} · {projectName}
          </p>
        </div>
      </header>

      <dl className="gantt-dates-list">
        <div className="gantt-date-row">
          <dt className="gantt-date-label">Planned start date</dt>
          <dd className="gantt-date-value" data-testid="drilldown-start-date">
            {startText}
          </dd>
        </div>
        <div className="gantt-date-row">
          <dt className="gantt-date-label">Due date</dt>
          <dd className="gantt-date-value" data-testid="drilldown-due-date">
            {dueText}
          </dd>
        </div>
      </dl>

      {prerequisites.length > 0 && (
        <div className="gantt-prereqs-list" data-testid="drilldown-prerequisites">
          {prerequisites.map((prereq) => (
            <div
              key={prereq.task.id}
              className="gantt-prereq-card"
              data-testid={`prereq-card-${prereq.task.id}`}
            >
              <div className="gantt-prereq-info">
                <strong className="gantt-prereq-heading">
                  Blocked by {prereq.task.readableId}
                </strong>
                <p className="gantt-prereq-meta">
                  {prereq.task.title} · {prereq.dateRangeLabel}
                </p>
              </div>
              <button
                type="button"
                className="gantt-btn-secondary gantt-btn-sm"
                data-testid={`open-prereq-btn-${prereq.task.id}`}
                onClick={() => onSelectPrerequisite(prereq.task.id)}
              >
                {GANTT_TIMELINE_COPY.openPrerequisite}
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="gantt-drilldown-actions">
        <button
          type="button"
          className="gantt-btn-primary"
          data-testid="drilldown-open-task-btn"
          onClick={() => onOpenTask(task)}
        >
          {GANTT_TIMELINE_COPY.openTask}
        </button>
        <button
          type="button"
          className="gantt-btn-secondary"
          data-testid="drilldown-back-btn"
          onClick={onBack}
        >
          {GANTT_TIMELINE_COPY.backToTimeline}
        </button>
      </div>
    </section>
  );
}
