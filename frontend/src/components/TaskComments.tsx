import { useEffect, useState } from 'react';
import { TaskComposer } from './TaskComposer';
import './TaskComments.css';

interface AuthorInfo {
  id: string;
  email: string;
}

export interface TaskCommentData {
  id: string;
  taskId: string;
  body: string;
  createdAt: string;
  author: AuthorInfo;
}

export interface TaskCommentsProps {
  taskId: string;
  taskReadableId?: string;
  taskTitle?: string;
  comments?: readonly TaskCommentData[];
  loading: boolean;
  error?: Error | null;
  onRefresh: () => void;
  onViewReaderMode: () => void;
  onAddComment?: (body: string) => Promise<unknown>;
}

export function TaskComments({
  taskId,
  taskReadableId = 'the-task',
  taskTitle = 'Task title',
  comments = [],
  loading = false,
  error = null,
  onRefresh,
  onAddComment,
}: TaskCommentsProps) {
  const [displayComments, setDisplayComments] = useState<readonly TaskCommentData[]>(comments);

  useEffect(() => {
    setDisplayComments(comments);
  }, [comments]);

  const emptyState = displayComments.length === 0 && !loading;
  const orderedComments = [...displayComments].sort((left, right) =>
    new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime()
  );

  const handleAddComment = async (body: string) => {
    if (!onAddComment) return undefined;

    const result = await onAddComment(body);
    const created = result as Partial<TaskCommentData> | undefined;
    setDisplayComments((current) => [...current, {
      id: created?.id || `local-${Date.now()}`,
      taskId: created?.taskId || taskId,
      body: created?.body || body,
      author: created?.author || { id: 'local', email: 'You' },
      createdAt: created?.createdAt || new Date().toISOString(),
    }]);
    return result;
  };

  const formatTimestamp = (value: string) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Unknown time';
    const month = date.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
    const day = date.getUTCDate();
    const hours = String(date.getUTCHours()).padStart(2, '0');
    const minutes = String(date.getUTCMinutes()).padStart(2, '0');
    return `${day} ${month}, ${hours}:${minutes}`;
  };

  return (
    <article className="task-comments">
      <div className="task-comments__header">
        <h2 className="task-comments__title">Task comments</h2>
        <p className="task-comments__context">
          {taskReadableId} \u2027 <span>{taskTitle}</span>
        </p>
        {error && (
          <div className="task-comments__error" role="alert">
            <strong>Error:</strong> {error.message || 'Unknown error'}
          </div>
        )}
      </div>

      {loading ? (
        <div className="task-comments__skeleton">
          <div className="task-comments__skeleton-item" />
          <div className="task-comments__skeleton-item" />
          <div className="task-comments__skeleton-item" />
          <div className="task-comments__skeleton-item" />
        </div>
      ) : emptyState ? (
        <div className="task-comments__empty">
          <p>No comments yet. Start the discussion.</p>
          <TaskComposer taskId={taskId} onRefresh={onRefresh} onAddComment={handleAddComment} />
        </div>
      ) : error ? (
        <div className="task-comments__error-state" role="alert">
          <p>{error.message || 'Failed to load comments'}</p>
          <button onClick={() => onRefresh()}>Retry loading comments</button>
        </div>
      ) : null}

      {!loading && !emptyState && !error && (
        <>
          <div className="task-comments__comments-list">
            {orderedComments.map((comment) => (
              <div
                key={comment.id}
                className="task-comments__comment-item"
                data-testid="comment-item"
                data-id={comment.id}
              >
                <div className="task-comments__comment-header">
                  <span className="task-comments__author-email">
                    {comment.author.email}
                  </span>
                  <span className="task-comments__author-email task-comments__author-email--timestamp">
                    {comment.author.email} ·{' '}{formatTimestamp(comment.createdAt)}
                  </span>
                  <time
                    className="task-comments__timestamp"
                    dateTime={comment.createdAt}
                  >
                    {formatTimestamp(comment.createdAt)}
                  </time>
                </div>
                <p className="task-comments__comment-body">{comment.body}</p>
              </div>
            ))}
          </div>

          {comments.length > 0 && (
            <div className="task-comments__pagination">
              <span className="task-comments__pagination-info">
                Page {1} of {Math.max(1, Math.ceil(comments.length / 20))} · 
                {comments.length.toLocaleString()} comments
              </span>
              <button className="task-comments__page-button" disabled={true}>
                Previous page
              </button>
              <button className="task-comments__page-button" disabled={true}>
                Next page
              </button>
            </div>
          )}

          <TaskComposer
            taskId={taskId}
            onRefresh={onRefresh}
            onAddComment={handleAddComment}
          />
        </>
      )}

      {loading && (
        <TaskComposer
          taskId={taskId}
          onRefresh={onRefresh}
          onAddComment={handleAddComment}
        />
      )}
    </article>
  );
}
