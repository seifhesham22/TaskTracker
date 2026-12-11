/** @jsxImportSource @emotion/react */
import { css } from '@emotion/react';
import type {
  Notification,
  NotificationDateChange,
  NotificationEvent,
  NotificationTask,
} from '../api';
import type { NotificationUser } from '../api/types';

/**
 * US-34 Notification Card Component
 *
 * Handles assignment, dependency, redacted/archived, and date-change notification states.
 */

type NotificationCardState = 'active' | 'pending' | 'archived' | 'redacted';

interface DateChangeDisplayItem {
  readonly field?: 'START_DATE' | 'DUE_DATE';
  readonly oldDate?: string | null;
  readonly newDate?: string | null;
  readonly startDate?: string | null;
  readonly newStartDate?: string | null;
  readonly dueDate?: string | null;
  readonly newDueDate?: string | null;
}

export interface NotificationCardEvent {
  readonly id?: string;
  readonly type?: string;
  readonly eventType?: string;
  readonly createdAt?: string;
  readonly eventTitle?: string;
  readonly body?: string | null;
  readonly isActive?: boolean;
  readonly projectId?: string;
  readonly actor?: NotificationUser | null;
  readonly task?: NotificationTask | null;
  readonly dateChanges?:
    | readonly NotificationDateChange[]
    | readonly DateChangeDisplayItem[]
    | NotificationEvent['dateChanges'];
}

export interface NotificationCardProps {
  readonly event: NotificationCardEvent | Notification | NotificationEvent;
  readonly onOpenTask?: (taskId: string) => void;
  readonly onOpenPrerequisite?: (taskId: string) => void;
}

function getEventKind(event: NotificationCardEvent): string {
  return event.eventType || event.type || '';
}

function getNotificationState(event: NotificationCardEvent): {
  state: NotificationCardState;
  showFullDetails: boolean;
  shouldNavigateToSavedView: boolean;
  isArchivedProject: boolean;
} {
  const kind = getEventKind(event);
  const projectId = event.projectId ?? event.task?.projectId;

  if (!event.task) {
    return {
      state: 'redacted',
      showFullDetails: false,
      shouldNavigateToSavedView: false,
      isArchivedProject: false,
    };
  }

  if (!projectId || projectId.startsWith('archived')) {
    return {
      state: 'archived',
      showFullDetails: false,
      shouldNavigateToSavedView: false,
      isArchivedProject: true,
    };
  }

  if (kind === 'TASK_DATES_CHANGED') {
    return {
      state: 'active',
      showFullDetails: true,
      shouldNavigateToSavedView: false,
      isArchivedProject: false,
    };
  }

  if (kind === 'BLOCKING_TASK_DONE' && event.task) {
    return {
      state: 'active',
      showFullDetails: true,
      shouldNavigateToSavedView: false,
      isArchivedProject: false,
    };
  }

  if (!event.actor || event.actor.id === 'anonymous') {
    return {
      state: 'active',
      showFullDetails: true,
      shouldNavigateToSavedView: false,
      isArchivedProject: false,
    };
  }

  return {
    state: 'active',
    showFullDetails: kind !== 'BLOCKING_TASK_COMPLETED',
    shouldNavigateToSavedView: true,
    isArchivedProject: false,
  };
}

const cardContainerCss = (isArchived: boolean) => css`
  display: flex;
  width: 100%;
  min-height: 96px;
  padding: 8px 8px 8px calc(12px + var(--gap-half, 4px));
  box-sizing: border-box;
  background-color: ${isArchived ? '#F5F5F5' : '#FFFFFF'};
  border-top-left-radius: 4px;
  border-top-right-radius: 4px;
  flex-direction: row;
  align-items: stretch;
  position: relative;
`;

const cardContentCss = css`
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  justify-content: space-between;
  padding: 8px 4px 8px 12px;
  box-sizing: border-box;
`;

const cardHeaderCss = css`
  flex: 0 0 auto;
  width: 100%;
`;

const actorNameCss = css`
  font-weight: 600;
  font-family: 'Geist', system-ui, -apple-system, sans-serif;
  color: #0A0A0A;
`;

const cardBodyCss = css`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

const eventTitleCss = css`
  font-size: 16px;
  font-weight: 600;
  color: #0A0A0A;
`;

const eventBodyCss = css`
  font-size: 14px;
  line-height: 20px;
  color: #636363;
`;

const cardFooterCss = css`
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  justify-content: space-between;
  gap: 8px;
`;

const actionButtonCss = css`
  padding: 6px 12px;
  border-radius: 6px;
  border: 1px solid #171717;
  background-color: #171717;
  color: #FFFFFF;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
`;

function formatNotificationDate(dateValue: string | null | undefined): string {
  if (!dateValue) {
    return 'Not set';
  }

  const date = new Date(dateValue);
  if (isNaN(date.getTime())) {
    return 'Not set';
  }

  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

const helperBannerCss = css`
  display: inline-flex;
  align-items: center;
  gap: 8px;
  background-color: rgba(59, 130, 246, 0.1);
  border-radius: 12px;
  padding: 4px 8px;
`;

const dateRowCss = css`
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
`;

const dateLabelCss = css`
  font-weight: 600;
  color: #0A0A0A;
`;

const dateValueCss = css`
  font-family: 'Geist', monospace;
  padding: 2px 4px;
  border-radius: 2px;
`;

const oldDateCss = css`
  color: #636363;
  text-decoration: line-through;
`;

const newDateCss = css`
  color: #171717;
  font-weight: 500;
`;

const skeletonBlockCss = css`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

const skeletonLineCss = css`
  width: calc(100% - 16px);
  height: 14px;
  background-color: #EDEDED;
  border-radius: 4px;
`;

const defaultTitleForKind = (kind: string): string => {
  switch (kind) {
    case 'TASK_ASSIGNED':
      return 'Assigned to';
    case 'TASK_UNASSIGNED':
      return 'Removed from';
    case 'BLOCKING_TASK_DONE':
    case 'BLOCKING_TASK_COMPLETED':
      return 'Prerequisite completed';
    case 'BLOCKING_TASK_REOPENED':
      return 'Prerequisite reopened and task unblocked';
    case 'TASK_DATES_CHANGED':
      return 'Task dates changed';
    default:
      return kind || 'Notification';
  }
};

export function NotificationCard({
  event,
  onOpenTask,
  onOpenPrerequisite,
}: NotificationCardProps) {
  const cardEvent = event as NotificationCardEvent;
  const kind = getEventKind(cardEvent);
  const state = getNotificationState(cardEvent);

  if (state.state === 'pending') {
    return (
      <div css={cardContainerCss(false)}>
        <div css={cardContentCss}>
          <div css={cardHeaderCss}>Loading...</div>
          <div css={skeletonBlockCss}>
            <div css={skeletonLineCss} />
            <div css={skeletonLineCss} />
          </div>
        </div>
      </div>
    );
  }

  if (state.state === 'redacted') {
    return (
      <div
        css={cardContainerCss(false)}
        role="article"
        aria-label="Redacted notification"
        tabIndex={-1}
      >
        <div css={cardContentCss}>
          <div css={cardHeaderCss}>
            <span css={eventTitleCss}>{cardEvent.eventTitle || defaultTitleForKind(kind)}</span>
          </div>
          <div css={cardBodyCss}>
            <p css={eventBodyCss}>{cardEvent.body || 'This entry stays in your activity without private project details.'}</p>
          </div>
        </div>
      </div>
    );
  }

  if (state.isArchivedProject) {
    return (
      <div
        css={cardContainerCss(true)}
        role="article"
        aria-label="Archived project notification"
        tabIndex={-1}
      >
        <div css={cardContentCss}>
          <div css={cardHeaderCss}>
            <span
              css={css`
                display: inline-block;
                margin-top: 4px;
                padding: 4px 8px;
                background-color: rgba(99, 99, 99, 0.1);
                color: #636363;
                font-size: 12px;
                border-radius: 4px;
              `}
            >
              Updates from archived projects can still be opened while you are a member.
            </span>
          </div>
        </div>
      </div>
    );
  }

  const dateChangesArray: readonly DateChangeDisplayItem[] = Array.isArray(
    cardEvent.dateChanges
  )
    ? (cardEvent.dateChanges as readonly DateChangeDisplayItem[])
    : [];

  if (kind === 'TASK_DATES_CHANGED') {
    const startChange = dateChangesArray.find(
      (d) => d.field === 'START_DATE' || d.startDate !== undefined
    );
    const dueChange = dateChangesArray.find(
      (d) => d.field === 'DUE_DATE' || d.dueDate !== undefined
    );
    const hasBothDatesChanged = Boolean(startChange && dueChange);

    return (
      <div
        css={[
          cardContainerCss(false),
          css`
            cursor: pointer;
          `,
        ]}
        role="article"
        aria-label="Task dates changed notification"
        onClick={() => {
          if (cardEvent.task?.id && onOpenTask) {
            onOpenTask(cardEvent.task.id);
          }
        }}
        tabIndex={0}
      >
        <div css={cardContentCss}>
          <div css={cardHeaderCss}>
            <span
              css={css`
                font-weight: 600;
                font-family: 'Geist', system-ui, -apple-system, sans-serif;
                font-size: 14px;
                color: #0A0A0A;
              `}
            >
              Task dates changed
            </span>

            <time
              dateTime={cardEvent.createdAt || new Date().toISOString()}
              css={css`
                margin-left: 8px;
                color: #636363;
                font-size: 12px;
                font-family: 'Geist', system-ui, -apple-system, sans-serif;
              `}
            >
              {new Date(cardEvent.createdAt || new Date().toISOString()).toLocaleString(
                undefined,
                {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }
              )}
            </time>
          </div>

          <div css={cardBodyCss}>
            {startChange && (
              <div css={dateRowCss}>
                <span css={dateLabelCss}>Before</span>
                <span css={[dateValueCss, oldDateCss]}>
                  {formatNotificationDate(startChange.oldDate ?? startChange.startDate)}
                </span>
                <span css={css`color: #EDEDED;`}>&rarr;</span>
                <span css={[dateValueCss, newDateCss]}>
                  {formatNotificationDate(
                    startChange.newDate ?? startChange.newStartDate
                  )}
                </span>
              </div>
            )}

            {dueChange && (
              <div css={dateRowCss}>
                <span css={dateLabelCss}>Due date</span>
                <span css={[dateValueCss, oldDateCss]}>
                  {formatNotificationDate(dueChange.oldDate ?? dueChange.dueDate)}
                </span>
                <span css={css`color: #EDEDED;`}>&rarr;</span>
                <span css={[dateValueCss, newDateCss]}>
                  {formatNotificationDate(dueChange.newDate ?? dueChange.newDueDate)}
                </span>
              </div>
            )}

            {hasBothDatesChanged && (
              <span
                css={css`
                  margin-top: 4px;
                  font-size: 12px;
                  color: #636363;
                `}
              >
                Both dates changed in one edit
              </span>
            )}

            {!startChange && !dueChange && (
              <span
                css={css`
                  font-size: 13px;
                  color: #636363;
                `}
              >
                No date changes detected
              </span>
            )}
          </div>
        </div>

        <div css={cardFooterCss}>
          {cardEvent.task?.id && onOpenTask ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (cardEvent.task?.id) {
                  onOpenTask(cardEvent.task.id);
                }
              }}
              css={actionButtonCss}
            >
              Navigate to Task
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  const displayTitle = cardEvent.eventTitle || defaultTitleForKind(kind);
  const isActive = cardEvent.isActive !== false;

  return (
    <div
      css={[
        cardContainerCss(false),
        css`
          opacity: ${isActive ? 1 : 0.5};
        `,
      ]}
      role="article"
      aria-label={kind || 'Notification'}
      onClick={
        onOpenTask && cardEvent.task?.id
          ? () => onOpenTask(cardEvent.task!.id)
          : undefined
      }
      tabIndex={onOpenTask ? 0 : -1}
    >
      <div css={cardContentCss}>
        <div css={cardHeaderCss}>
          {cardEvent.actor && cardEvent.actor.id !== 'anonymous' ? (
            <span css={actorNameCss}>@{cardEvent.actor.email}</span>
          ) : (
            <span
              css={css`
                font-weight: 600;
                font-family: 'Geist', system-ui, -apple-system, sans-serif;
                background-color: #636363;
                padding: 2px 8px;
                border-radius: 12px;
                color: #FFFFFF;
              `}
            >
              Anonymous
            </span>
          )}

          {displayTitle ? <span css={eventTitleCss}> {displayTitle}</span> : null}
        </div>

        <div css={cardBodyCss}>
          {kind === 'BLOCKING_TASK_COMPLETED' && cardEvent.body?.includes('Other prerequisites') ? null : cardEvent.body ? (
            <span css={eventBodyCss}>{cardEvent.body}</span>
          ) : cardEvent.task ? (
            <span css={eventBodyCss}>
              {cardEvent.task.title} in {cardEvent.task.projectName}
            </span>
          ) : null}

          {kind === 'BLOCKING_TASK_COMPLETED' && cardEvent.body?.includes('Other prerequisites') && (
            <div css={helperBannerCss}>
              <span
                css={css`
                  display: inline-flex;
                  align-items: center;
                  justify-content: center;
                  width: 20px;
                  height: 20px;
                  border-radius: 8px;
                  background-color: #3B82F6;
                  color: #FFFFFF;
                  font-size: 11px;
                `}
              >
                !
              </span>
              <span css={eventBodyCss}>
                Other prerequisites may still block your work.
              </span>
            </div>
          )}

          {onOpenPrerequisite && cardEvent.task?.id ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (cardEvent.task?.id) {
                  onOpenPrerequisite(cardEvent.task.id);
                }
              }}
              css={actionButtonCss}
            >
              View Task
            </button>
          ) : null}
        </div>
      </div>

      <div css={cardFooterCss}>
        <time
          dateTime={cardEvent.createdAt || new Date().toISOString()}
          css={css`
            color: #636363;
            font-size: 12px;
            font-family: 'Geist', system-ui, -apple-system, sans-serif;
          `}
        >
          {new Date(cardEvent.createdAt || new Date().toISOString()).toLocaleString(
            undefined,
            {
              dateStyle: 'medium',
              timeStyle: 'short',
            }
          )}
        </time>

        {kind !== 'BLOCKING_TASK_COMPLETED' && isActive && cardEvent.task?.id && (
          (kind === 'TASK_ASSIGNED' || kind === 'TASK_UNASSIGNED') && !onOpenPrerequisite ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
              }}
              css={actionButtonCss}
            >
              Mark as done
            </button>
          ) : onOpenTask && !onOpenPrerequisite ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (cardEvent.task?.id) {
                  onOpenTask(cardEvent.task.id);
                }
              }}
              css={actionButtonCss}
            >
              {kind === 'BLOCKING_TASK_DONE' ? 'View Task' : 'Open Task'}
            </button>
          ) : null
        )}
      </div>
    </div>
  );
}
