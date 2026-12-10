import { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { NotificationCard } from '../components/NotificationCard';
import './NotificationInboxPage.css';

export function NotificationInboxPage() {
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState<
    Array<{
      id: string;
      type: string;
      createdAt: string;
      actor?: { id: string; email: string } | null;
      task?: {
        id: string;
        readableId: string;
        title: string;
        projectId: string;
        projectName: string;
        boardId: string;
      } | null;
      dateChanges: Array<{ field: string; oldDate?: string; newDate?: string }> | [];
    }>
  >([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [hasPreviousPage, setHasPreviousPage] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchNotifications = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      const result = await api.notification.fetchNotifications(page, pageSize);
      setNotifications(result.items);
      setTotalCount(result.totalCount);
      setHasNextPage(result.hasNextPage);
      setHasPreviousPage(result.hasPreviousPage);
    } catch (err: unknown) {
      if ((err as any).code === 'AUTH_NOT_AUTHENTICATED') {
        navigate('/login');
        return;
      }
      setError(
        err instanceof Error ? err.message : 'An error occurred while loading notifications.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [page, pageSize, navigate]);

  const handleRefresh = async () => {
    if (isRefreshing) return;
    try {
      setIsRefreshing(true);
      setError(null);
      const result = await api.notification.fetchNotifications(1, pageSize);
      
      // Merge by notification ID to avoid duplicates
      const existingIds = new Set(notifications.map((n) => n.id));
      const newNotifications = result.items.filter((n) => !existingIds.has(n.id));
      
      if (newNotifications.length > 0) {
        setNotifications([...newNotifications, ...notifications]);
        setTotalCount(result.totalCount);
        setHasNextPage(result.hasNextPage);
        setHasPreviousPage(result.hasPreviousPage);
      } else {
        // No new notifications, restore original page
        setPage(page);
      }
      
      // Show success message briefly
      const originalTitle = document.title;
      document.title = 'Notifications refreshed';
      setTimeout(() => {
        document.title = originalTitle;
      }, 2000);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'An error occurred while refreshing notifications.',
      );
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchNotifications();
  }, [fetchNotifications]);

  const handleTaskClick = async (taskId: string) => {
    // Recheck access and navigate to task
    try {
      await api.board.getBoard(taskId);
      navigate(`/projects/${task.projectId}/boards/${task.boardId}/tasks/${taskId}`);
    } catch (err) {
      // Access denied - navigation will be handled by the app
      console.error('Cannot open task:', err);
    }
  };

  const handleOpenTask = async (taskId: string) => {
    try {
      await api.board.getBoard(taskId);
      navigate(`/projects/${task.projectId}/boards/${task.boardId}/tasks/${taskId}`);
    } catch (err) {
      console.error('Cannot open task:', err);
    }
  };

  const handleBackToNotifications = () => {
    // Restore scroll position and go back to inbox
    window.scrollTo({ top: 0, behavior: 'smooth' });
    navigate(-1);
  };

  return (
    <div className="notification-inbox-page">
      <header className="notifications-header">
        <h1 className="notifications-title">Notifications</h1>
        <span className="notifications-subtitle">Your activity · Newest first</span>
      </header>

      {isLoading && !notifications.length && (
        <div className="loading-state">
          <p>Loading your notifications…</p>
        </div>
      )}

      {!isLoading && error && (
        <div className="error-state">
          <h2 className="error-title">{error}</h2>
          <button onClick={fetchNotifications}>Try again</button>
        </div>
      )}

      {!isLoading && !error && notifications.length === 0 && (
        <div className="empty-state">
          <p>No notifications yet. Relevant task updates will appear here.</p>
        </div>
      )}

      {!isLoading && !error && notifications.length > 0 && (
        <>
          <div className="notifications-grid">
            {notifications.map((notification) => (
              <NotificationCard
                key={notification.id}
                eventTitle={getEventTitle(notification.type, notification.task, notification.actor)}
                body={getBodyText(notification)}
                timestamp={notification.createdAt}
                actorName={getActorName(notification.actor)}
                task={notification.task}
                notificationId={notification.id}
                isActive={!isRefreshing}
                onOpenTask={handleOpenTask}
                onClick={() => {}}
              />
            ))}
          </div>

          <div className="pagination-controls">
            <span className="pagination-info">
              Showing {Math.min((page - 1) * pageSize + 1, totalCount)}–{Math.min(page * pageSize, totalCount)} of {totalCount} notifications
            </span>
            <div className="pagination-buttons">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={!hasPreviousPage || isRefreshing}
                className="pagination-button"
              >
                Older
              </button>
              <button
                onClick={() => setPage((p) => {
                  const nextPage = p + 1;
                  if (nextPage <= Math.ceil(totalCount / pageSize)) {
                    fetchNotifications();
                  }
                  return nextPage;
                })}
                disabled={!hasNextPage || isRefreshing}
                className="pagination-button"
              >
                Newer
              </button>
            </div>
          </div>

          <div className="refresh-section">
            <button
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
  task: { title?: string } | null,
  actor: { email?: string } | null,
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

  // Access redaction cases
  if (!task && !actor) {
    return 'Task assignment update';
  }

  if (type === 'TASK_DATES_CHANGED' && task) {
    return baseTitles[type] || 'Task date update';
  }

  return baseTitles[type] || `${type} notification`;
}

function getBodyText(notification: any): string | null {
  if (!notification.task) {
    return null;
  }

  const task = notification.task;
  
  // Task deleted while membership remains
  if (!task.title && !task.readableId) {
    return null;
  }

  // Date changes for TASK_DATES_CHANGED
  if (notification.type === 'TASK_DATES_CHANGED' && notification.dateChanges.length > 0) {
    const changes = notification.dateChanges.map((dc: any) => {
      const field = dc.field;
      const oldDate = dc.oldDate || 'Not set';
      const newDate = dc.newDate || 'Not set';
      return `${field} changed from ${oldDate} to ${newDate}`;
    }).join(', ');
    return `Task dates: ${changes}`;
  }

  // Default body based on task info
  if (task.title) {
    return `Task "${task.title}" (${task.readableId})`;
  }

  return null;
}

function getActorName(actor: { email?: string } | null): string | null {
  if (!actor) {
    return null;
  }
  
  // Actor account unavailable
  if (!actor.email) {
    return 'Anonymous';
  }

  return actor.email.split('@')[0];
}
