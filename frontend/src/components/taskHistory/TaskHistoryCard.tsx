import React, { useState } from 'react';
import type { TaskFieldChange, TaskHistoryEntry } from '../../api/types';
import { formatDateForDisplay, formatFieldChange } from '../../utils/taskHistory';
import './TaskHistory.css';

interface TaskHistoryCardProps {
  readonly entry: TaskHistoryEntry;
}

export const TaskHistoryCard: React.FC<TaskHistoryCardProps> = ({ entry }) => {
  const { actor, createdAt, changes } = entry;
  const [expandedFields, setExpandedFields] = useState<Record<string, boolean>>({});

  return (
    <article className="task-history-card">
      <div className="actor-time-container">
        {actor ? (
          <>
            <span className="actor-avatar" aria-hidden="true">
              {actor.email.charAt(0).toUpperCase()}
            </span>
            <span className="actor-time-text">
              {actor.email} · {formatDateForDisplay(createdAt)}
            </span>
          </>
        ) : (
          <span className="actor-time-text">Initial task creation</span>
        )}
      </div>

      <div className="change-list-container">
        {changes.map((change: TaskFieldChange, index: number) => {
          const longText = change.newValue || change.oldValue || '';
          const isLongDescription =
            change.field === 'DESCRIPTION' && longText.length > 200;
          const fieldKey = `${change.field}-${index}`;
          const isExpanded = Boolean(expandedFields[fieldKey]);

          return (
            <div className="change-row" key={fieldKey}>
              <span className="change-row-label">{change.field}</span>
              <span className="change-row-text">
                {formatFieldChange(change.field, change.oldValue, change.newValue)}
              </span>

              {isLongDescription && (
                <div>
                  <p className="change-row-text">
                    {isExpanded ? longText : `${longText.substring(0, 200)}…`}
                  </p>
                  <button
                    type="button"
                    aria-label="View full description"
                    onClick={() =>
                      setExpandedFields((prev) => ({
                        ...prev,
                        [fieldKey]: !isExpanded,
                      }))
                    }
                  >
                    {isExpanded ? 'Hide full change' : 'View full change'}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </article>
  );
};

export default TaskHistoryCard;
