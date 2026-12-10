import { css } from '@emotion/react';

export interface NotificationCardProps {
  eventTitle: string;
  body?: string;
  timestamp: string;
  actorName?: string | null;
  task?: {
    id: string;
    title: string;
    projectId?: string | null;
  } | null;
  notificationId: string;
  isActive?: boolean;
  onOpenTask?: (taskId: string) => void;
  onClick?: () => void;
}

export function NotificationCard({
  eventTitle,
  body,
  timestamp,
  actorName,
  task,
  notificationId,
  isActive = true,
  onOpenTask,
  onClick,
}: NotificationCardProps) {
  const handleTaskClick = () => {
    if (onOpenTask && task?.id && !task.projectId?.startsWith('archived')) {
      onOpenTask(task.id);
    }
  };

  return (
    <div
      css={cardCss}
      role="article"
      aria-label={eventTitle}
      onClick={onClick ? handleTaskClick : undefined}
      tabIndex={onOpenTask && task?.id ? 0 : -1}
      style={{ opacity: isActive ? 1 : 0.5 }}
    >
      <div css={cardContentCss}>
        <div css={cardHeaderCss}>
          {actorName ? (
            <span css={actorNameCss}>{actorName}</span>
          ) : (
            <span css={anonymousLabelCss}>Anonymous</span>
          )}

          <span css={eventTitleCss}>{eventTitle}</span>

          {task && task.projectId?.startsWith('archived') && (
            <span css={archivedProjectBannerCss}>
              Updates from archived projects can still be opened while you are a member.
            </span>
          )}
        </div>

        {body ? <p css={bodyTextCss}>{body}</p> : null}

        <div css={cardFooterCss}>
          <time dateTime={timestamp} css={timestampCss}>
            {new Date(timestamp).toLocaleString(undefined, {
              dateStyle: 'medium',
              timeStyle: 'short',
            })}
          </time>

          <button
            onClick={handleTaskClick}
            disabled={!onOpenTask || !task?.id}
            css={actionButtonCss}
            style={{ opacity: (!onOpenTask || !task?.id) ? 0.5 : 1 }}
            aria-label={`Open task: ${task?.title}`}
          >
            {task ? `Open task #${task.id}` : 'Open task'}
          </button>
        </div>

        {!active && (
          <div css={redactionNoticeCss}>
            This entry stays in your activity without private project details.
          </div>
        )}
      </div>
    </div>
  );
}

const cardCss = css`
  max-width: 680px;
  margin: 0;
  padding: var(--space-4);
  background: var(--background);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
  cursor: ${props => (props.isActive ? 'pointer' : 'default')};
  transition: background-color 0.15s ease;
`;

const cardContentCss = css`
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
`;

const cardHeaderCss = css`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  flex-wrap: wrap;
`;

const actorNameCss = css`
  font-weight: 600;
  color: var(--foreground);
  font-size: 14px;
`;

const anonymousLabelCss = css`
  font-weight: 500;
  color: var(--muted-foreground, #636363);
  background-color: var(--background);
  padding: 2px 8px;
  border-radius: var(--radius-sm);
  font-size: 12px;
`;

const eventTitleCss = css`
  color: var(--foreground);
  font-weight: 500;
  flex-grow: 1;
`;

const archivedProjectBannerCss = css`
  display: inline-block;
  margin-top: 4px;
  padding: 4px 8px;
  background-color: rgba(231, 0, 11, 0.1);
  color: var(--destructive);
  font-size: 12px;
  border-radius: var(--radius-sm);
`;

const bodyTextCss = css`
  color: var(--muted-foreground, #636363);
  font-size: 14px;
  line-height: 1.5;
  margin: 0;
`;

const cardFooterCss = css`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  margin-top: auto;
`;

const timestampCss = css`
  color: var(--muted-foreground, #636363);
  font-size: 12px;
`;

const actionButtonCss = css`
  padding: 8px 16px;
  background-color: var(--primary, #171717);
  color: var(--primary-foreground, #FAFAFA);
  border: none;
  border-radius: var(--radius-sm);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.15s ease;
`;

const redactionNoticeCss = css`
  margin-top: 8px;
  padding: 6px 10px;
  background-color: rgba(231, 0, 11, 0.08);
  color: var(--muted-foreground, #636363);
  font-size: 12px;
  border-radius: var(--radius-sm);
  display: inline-block;
`;
