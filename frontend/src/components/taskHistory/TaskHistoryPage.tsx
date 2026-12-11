import React, { useEffect, useMemo, useState } from 'react';
import { defaultTokenStorage } from '../../auth/TokenStorage';
import { FetchHttpClient } from '../../api/HttpClient';
import { appConfig } from '../../config/AppConfig';
import type { TaskHistoryEntry, TaskHistoryPage as TaskHistoryPageData } from '../../api/types';
import { formatFieldChange } from '../../utils/taskHistory';
import './TaskHistory.css';

interface TaskHistoryPageProps {
  readonly taskId: string;
}

const TASK_HISTORY_QUERY = `
  query TaskHistoryPage($taskId: UUID!, $page: Int!, $pageSize: Int!) {
    taskHistory(taskId: $taskId, page: $page, pageSize: $pageSize) {
      items {
        id
        taskId
        createdAt
        actor {
          id
          email
        }
        changes {
          field
          oldValue
          newValue
          assignee {
            id
            email
          }
        }
      }
      totalCount
      totalPages
      page
      pageSize
      hasNextPage
      hasPreviousPage
    }
  }
`;

const TaskHistoryPage: React.FC<TaskHistoryPageProps> = ({ taskId }) => {
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [data, setData] = useState<{ taskHistory: TaskHistoryPageData } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const client = useMemo(
    () =>
      new FetchHttpClient(
        appConfig.apiBaseUrl,
        undefined,
        () => defaultTokenStorage.getToken(),
      ),
    [],
  );

  useEffect(() => {
    let isCancelled = false;

    const loadHistory = async () => {
      try {
        const res = await client.post<{
          data?: { taskHistory?: TaskHistoryPageData };
          errors?: Array<{ message?: string }>;
        }>('/graphql', {
          query: TASK_HISTORY_QUERY,
          variables: { taskId, page, pageSize },
        });

        if (isCancelled) return;

        if (res.errors && res.errors.length > 0) {
          setError(res.errors[0].message || 'Failed to load task history.');
          return;
        }

        if (res.data?.taskHistory) {
          setData({ taskHistory: res.data.taskHistory });
          setError(null);
        }
      } catch (err: unknown) {
        if (!isCancelled) {
          setError(
            err instanceof Error ? err.message : 'Task history API is unavailable.',
          );
        }
      } finally {
        if (!isCancelled) {
          setLoading(false);
        }
      }
    };

    void loadHistory();

    return () => {
      isCancelled = true;
    };
  }, [client, taskId, page]);

  const multiFieldChanges = useMemo(() => {
    if (loading || !data?.taskHistory || data.taskHistory.items.length === 0) {
      return null;
    }

    const totalChanges = data.taskHistory.items.reduce(
      (sum, entry) => sum + entry.changes.length,
      0,
    );

    return (
      <div className="multi-field-changes">
        <span>{totalChanges} fields changed</span>
      </div>
    );
  }, [data, loading]);

  const entries = data?.taskHistory?.items ?? [];

  const renderActorTime = (entry: TaskHistoryEntry) => {
    if (!entry.actor && entry.changes.length === 0) {
      return <span className="actor-time-text">Initial task creation</span>;
    }

    const actorEmail = entry.actor?.email || 'unknown@example.com';
    const timeAgo = entry.createdAt
      ? new Date(entry.createdAt).toLocaleString('en-US', {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : '';

    return (
      <div className="actor-time-container">
        <span className="actor-avatar" aria-hidden="true">
          {actorEmail.charAt(0).toUpperCase()}
        </span>
        <span className="actor-time-text">
          {actorEmail} · {timeAgo}
        </span>
      </div>
    );
  };

  return (
    <div className="task-history-list">
      {multiFieldChanges}

      <header className="task-header">
        <h2>Task History</h2>
      </header>

      {error && (
        <div role="alert" className="change-row">
          <span className="change-row-text">{error}</span>
        </div>
      )}

      {loading ? (
        <div className="loading-skeleton" aria-busy="true">
          <p className="change-row-text">Loading task history…</p>
        </div>
      ) : entries.length > 0 ? (
        <div>
          {entries.map((entry, index) => (
            <article className="task-history-card" key={entry.id || `entry-${index}`}>
              {renderActorTime(entry)}

              <div className="change-list-container">
                {entry.changes.map((change, changeIndex) => (
                  <div className="change-row" key={`${change.field}-${changeIndex}`}>
                    <span className="change-row-label">{change.field}</span>
                    <span className="change-row-text">
                      {formatFieldChange(change.field, change.oldValue, change.newValue)}
                    </span>
                  </div>
                ))}
              </div>
            </article>
          ))}

          <div className="task-header">
            <button
              type="button"
              disabled={!data?.taskHistory.hasPreviousPage}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </button>
            <button
              type="button"
              disabled={!data?.taskHistory.hasNextPage}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        </div>
      ) : !error ? (
        <div className="task-history-card">
          <h3>Empty State</h3>
          <p>No changes recorded. Initial task creation not tracked separately.</p>
        </div>
      ) : null}

      <div className="change-row">
        <span className="change-row-text">
          🔒 All history entries are read-only. History cannot be edited or deleted by any role.
        </span>
      </div>
    </div>
  );
};

export default TaskHistoryPage;
