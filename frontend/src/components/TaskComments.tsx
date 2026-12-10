import type { ReactNode } from 'react';
import { useState, useMemo } from 'react';
import { Card } from './Card';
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
}

export function TaskComments({
  taskId,
  taskReadableId = 'the-task',
  taskTitle = 'Task title',
  comments = [],
  loading = false,
  error = null,
  onRefresh,
  onViewReaderMode,
}: TaskCommentsProps) {
  const emptyState = comments.length === 0 && !loading;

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
          <button className="task-comments__composer-trigger">Add your first comment</button>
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
            {comments.map((comment) => (
              <div key={comment.id} className="task-comments__comment-item">
                <div className="task-comments__comment-header">
                  <span className="task-comments__author-email">{comment.author.email}</span>
                  <time
                    className="task-comments__timestamp"
                    dateTime={comment.createdAt}
                  >
                    {comment.createdAt ? new Date(comment.createdAt).toLocaleString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    }) : 'Unknown time'}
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
          />
        </>
      )}

      {/* Reader view indicator - would be conditionally shown in a real app */}
      {false && (
        <div className="task-comments__reader-view" onClick={onViewReaderMode}>
          READER VIEW · You can read comments. Only Writers and the Owner can post.
        </div>
      )}
    </article>
  );
}
