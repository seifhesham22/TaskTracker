import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, type Notification } from '../api';
import { NotificationCard } from '../components/NotificationCard';
import './NotificationInboxPage.css';

export function NotificationInboxPage() {
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState<readonly Notification[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [hasPreviousPage, setHasPreviousPage] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshSuccess, setRefreshSuccess] = useState(false);

  const loadNotifications = useCallback(
    async (targetPage: number) => {
      setIsLoading(true);
      setError(null);
      try {
        const result = await api.notification.fetchNotifications(targetPage, pageSize);
        setNotifications(result.items);
        setTotalCount(result.totalCount);
        setHasNextPage(result.hasNextPage);
        setHasPreviousPage(result.hasPreviousPage);
      } catch (err: unknown) {
        if ((err as { code?: string })?.code === 'AUTH_NOT_AUTHENTICATED') {
          navigate('/login');
          return;
        }
        setError(
          err instanceof Error
            ? "Couldn't load notifications"
            : 'An error occurred while loading notifications.',
        );
      } finally {
        setIsLoading(false);
      }
    },
    [pageSize, navigate],
  );

  useEffect(() => {
    let isCancelled = false;

    const runInitialFetch = async () => {
      try {
        const result = await api.notification.fetchNotifications(page, pageSize);
        if (!isCancelled) {
          setNotifications(result.items);
          setTotalCount(result.totalCount);
          setHasNextPage(result.hasNextPage);
          setHasPreviousPage(result.hasPreviousPage);
          setError(null);
        }
      } catch (err: unknown) {
        if (!isCancelled) {
          if ((err as { code?: string })?.code === 'AUTH_NOT_AUTHENTICATED') {
            navigate('/login');
            return;
          }
          setError(
            err instanceof Error
              ? "Couldn't load notifications"
              : 'An error occurred while loading notifications.',
          );
        }
      } finally {
        if (!isCancelled) {
          setIsLoading(false);
        }
      }
    };

    void runInitialFetch();

    return () => {
      isCancelled = true;
    };
  }, [page, pageSize, navigate]);

  const handleRefresh = async () => {
    if (isRefreshing) return;
    try {
      setIsRefreshing(true);
      setRefreshSuccess(false);
      setError(null);
      const result = await api.notification.fetchNotifications(1, pageSize);

      const existingIds = new Set(notifications.map((n) => n.id));
      const newNotifications = result.items.filter((n) => !existingIds.has(n.id));

      if (newNotifications.length > 0) {
        setNotifications([...newNotifications, ...notifications]);
        setTotalCount(result.totalCount);
        setHasNextPage(result.hasNextPage);
        setHasPreviousPage(result.hasPreviousPage);
      }

      setRefreshSuccess(true);
      const originalTitle = document.title;
      document.title = 'Notifications refreshed';
      setTimeout(() => {
        document.title = originalTitle;
        setRefreshSuccess(false);
      }, 2000);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? "Couldn't refresh notifications"
          : 'An error occurred while refreshing notifications.',
      );
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleOpenTask = (taskId: string) => {
    const matched = notifications.find((n) => n.task?.id === taskId);
    const task = matched?.task;
    if (task?.boardId) {
      navigate(`/boards/${task.boardId}?taskId=${taskId}`);
      return;
    }
    navigate(`/tasks?taskId=${taskId}`);
  };

  const handleBackToNotifications = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    navigate(-1);
  };

  return (
    <div className="notification-inbox-page">
      <header className="notifications-header">
        <h1 className="notifications-title">Notifications</h1>
        <span className="notifications-subtitle">Your activity · Newest first</span>
      </header>

      {isLoading && notifications.length === 0 && (
        <div className="loading-state">
          <p>Loading your notifications…</p>
        </div>
      )}

      {!isLoading && error && (
        <div className="error-state">
          <h2 className="error-title">{error}</h2>
          <button
            type="button"
            onClick={() => {
              void loadNotifications(page);
            }}
          >
            Try again
          </button>
        </div>
      )}

      {!isLoading && !error && notifications.length === 0 && (
        <div className="empty-state">
          <p>No notifications yet. Relevant task updates will appear here.</p>
        </div>
      )}

      {refreshSuccess && (
        <div className="refresh-success">Notifications refreshed</div>
      )}

      {!isLoading && !error && (
        <>
          <div className="notifications-grid">
            {notifications.map((notification) => (
              <NotificationCard
                key={notification.id}
                event={{
                  ...notification,
                  eventTitle: getEventTitle(
                    notification.type,
                    notification.task,
                    notification.actor,
                  ),
                  body: getBodyText(notification),
                }}
                onOpenTask={handleOpenTask}
              />
            ))}
          </div>

          <div className="pagination-controls">
            <span className="pagination-info">
              Showing {Math.min((page - 1) * pageSize + 1, totalCount)}–
              {Math.min(page * pageSize, totalCount)} of {totalCount} notifications
            </span>
            <div className="pagination-buttons">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={!hasPreviousPage || isRefreshing}
                className="pagination-button"
              >
                Older
              </button>
              <button
                type="button"
                onClick={() => setPage((p) => p + 1)}
                disabled={!hasNextPage || isRefreshing}
                className="pagination-button"
              >
                Newer
              </button>
            </div>
          </div>

          <div className="refresh-section">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="refresh-button"
            >
              {isRefreshing ? 'Refreshing your notifications…' : 'Refresh notifications'}
            </button>
          </div>
        </>
      )}

      {!isLoading && !error && notifications.length > 0 && (
        <div className="back-to-inbox">
          <Link to="/" onClick={handleBackToNotifications}>
            Back to notifications
          </Link>
        </div>
      )}
    </div>
  );
}

function getEventTitle(
  type: string,
  task: Notification['task'],
  actor: Notification['actor'],
): string {
  const baseTitles: Record<string, string> = {
    TASK_ASSIGNED: 'You were assigned a task',
    TASK_UNASSIGNED: 'You were unassigned from a task',
    BLOCKING_TASK_DONE: 'A blocking task was completed',
    BLOCKED_TASK_STARTED: 'A blocked task was started',
    TASK_DATES_CHANGED: 'Task dates were updated',
    SPRINT_ADDED: 'A sprint was added',
    SPRINT_REMOVED: 'A sprint was removed',
    SPRINT_CLOSED: 'A sprint was closed',
    BOARD_CREATED: 'A board was created',
  };

  if (!task && !actor) {
    return 'Task assignment update';
  }

  if (type === 'TASK_DATES_CHANGED' && task) {
    return baseTitles[type] || 'Task date update';
  }

  return baseTitles[type] || `${type} notification`;
}

function getBodyText(notification: Notification): string | null {
  if (!notification.task) {
    return null;
  }

  const task = notification.task;
  if (!task.title && !task.readableId) {
    return null;
  }

  if (notification.type === 'TASK_DATES_CHANGED' && notification.dateChanges.length > 0) {
    const changes = notification.dateChanges
      .map((dc) => {
        const field = dc.field;
        const oldDate = dc.oldDate || 'Not set';
        const newDate = dc.newDate || 'Not set';
        return `${field} changed from ${oldDate} to ${newDate}`;
      })
      .join(', ');
    return `Task dates: ${changes}`;
  }

  if (task.title) {
    return `Task "${task.title}" (${task.readableId})`;
  }

  return null;
}
