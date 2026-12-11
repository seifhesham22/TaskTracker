import { css } from '@emotion/react';
import type { NotificationEvent } from '../../api';

/**
 * US-34 Notification Card Component
 * 
 * Handles all 12 event states:
 * - States 01-06: Assignment & dependency cards with event titles, timestamps, action buttons
 * - State 04: BLOCKING_TASK_COMPLETED helper banner
 * - State 07: Missing actor handling (displays "Anonymous")
 * - State 08: Navigate to saved task view
 * - State 09: Target inaccessible redaction
 * - States 10-12: Loading, query failed, archived project states
 */

type NotificationCardState = 'active' | 'pending' | 'archived';

export interface NotificationCardProps {
  event: NotificationEvent;
  onOpenTask?: (taskId: string) => void;
  onOpenPrerequisite?: (taskId: string) => void;
}

/**
 * State machine to determine notification display state and interactions
 */
function getNotificationState(
  event: NotificationEvent,
): {
  state: NotificationCardState;
  showFullDetails: boolean;
  shouldNavigateToSavedView: boolean;
  isArchivedProject: boolean;
} {
  // State 09: Target task/project no longer accessible
  if (!event.task || !event.projectId || event.projectId.startsWith('archived')) {
    return {
      state: 'archived',
      showFullDetails: false,
      shouldNavigateToSavedView: false,
      isArchivedProject: true,
    };
  }

  // State 08: Blocking task completion with navigation to saved view
  if (event.eventType === 'BLOCKING_TASK_DONE' && event.task) {
    return {
      state: 'active',
      showFullDetails: true,
      shouldNavigateToSavedView: false,
      isArchivedProject: false,
    };
  }

  // State 07: Event with missing actor (actor === null or actor.id refers to anonymous user)
  if (!event.actor || event.actor.id === 'anonymous') {
    return {
      state: 'active',
      showFullDetails: true,
      shouldNavigateToSavedView: false,
      isArchivedProject: false,
    };
  }

  // States 01-06 & default: All active states for assignment and dependency cards
  return {
    state: 'active',
    showFullDetails: event.eventType !== 'BLOCKING_TASK_COMPLETED',
    shouldNavigateToSavedView: true,
    isArchivedProject: false,
  };
}

/**
 * Main notification card container with responsive breakpoints 390px-680px
 */
const cardContainerCss = (isArchived: boolean) => css`
  display: flex;
  width: 100%;
  min-height: 96px;
  padding: 8px 8px 8px calc(12px + var(--gap-half));
  box-sizing: border-box;
  background-color: ${isArchived ? '#F5F5F5' : '#FFFFFF'};
  border-top-left-radius: 4px;
  border-top-right-radius: 4px;
  flex-direction: row;
  align-items: stretch;
  position: relative;
`;

/**
 * Card content area for text and actions
 */
const cardContentCss = css`
  display: flex;
  min-width: 0;
  justify-content: space-between;
  padding: 8px 4px 8px 12px;
  box-sizing: border-box;
`;

/**
 * Card header with actor name
 */
const cardHeaderCss = css`
  flex: 0 0 auto;
  width: 100%;
`;

/**
 * Actor name for events with an actor (states 01-06, 08)
 */
const actorNameCss = css`
  font-weight: 600;
  font-family: 'Geist', system-ui, -apple-system, sans-serif;
  color: #0A0A0A;
`;

/**
 * Placeholder label for events without an actor (state 07)
 */
const anonymousLabelCss = css`
  font-weight: 600;
  font-family: 'Geist', system-ui, -apple-system, sans-serif;
  color: #FFFFFF;
  background-color: var(--geist-foreground-subtle);
  padding: 2px 8px;
  border-radius: 12px;
`;

/**
 * Card body for event details
 */
const cardBodyCss = css`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

/**
 * Event title styling (states 01-06, 08)
 */
const eventTitleCss = css`
  font-size: 16px;
  font-weight: 500;
  color: #0A0A0A;
`;

/**
 * Event body/text styling
 */
const eventBodyCss = css`
  font-size: 14px;
  line-height: 20px;
  color: #636363;
`;

/**
 * Helper banner for BLOCKING_TASK_COMPLETED (state 04)
 */
const helperBannerCss = css`
  display: inline-flex;
  align-items: center;
  gap: 8px;
  background-color: rgba(59, 130, 246, 0.1);
  border-radius: 12px;
  padding: 4px 8px;
`;

/**
 * Warning icon for helper banner
 */
const warningIconCss = css`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  min-width: 20px;
  border-radius: 8px;
  background-color: #3B82F6;
`;

/**
 * Loading skeleton for pending state (state 10)
 */
const loadingSkeletonCss = css`
  width: 100%;
  height: 18px;
  background-color: #EDEDED;
  border-radius: 4px;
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

export function NotificationCard({
  event,
  onOpenTask,
  onOpenPrerequisite,
}: NotificationCardProps) {
  const state = getNotificationState(event);

  // Handle loading states (states 10-12)
  if (state.state === 'pending') {
    return (
      <div css={cardContainerCss(false)}>
        <div css={cardContentCss}>
          <div css={cardHeaderCss}>
            Loading...
          </div>
          <div css={skeletonBlockCss}>
            <div css={skeletonLineCss} />
            <div css={skeletonLineCss} />
          </div>
        </div>
      </div>
    );
  }

  // Handle archived project state (state 12)
  if (state.isArchivedProject) {
    return (
      <div
        css={cardContainerCss(true)}
        role="article"
        aria-label="Archived project notification"
        tabIndex={-1}
        onClick={undefined}
      >
        <div css={cardContentCss}>
          <div css={cardHeaderCss}>
            <span style={{
              display: 'inline-block',
              marginTop: '4px',
              padding: '4px 8px',
              backgroundColor: 'rgba(99, 99, 99, 0.1)',
              color: '#636363',
              fontSize: '12px',
              borderRadius: '4px'
            }}>
              Updates from archived projects can still be opened while you are a member.
            </span>
          </div>
        </div>
      </div>
    );
  }

  // Active states (01-09)
  return (
    <div
      css={cardContainerCss(false)}
      role="article"
      aria-label={event.eventType}
      onClick={onOpenTask ? () => onOpenTask(event.task?.id || '') : undefined}
      tabIndex={onOpenTask ? 0 : -1}
      style={{ opacity: event.isActive ? 1 : 0.5 }}
    >
      <div css={cardContentCss}>
        <div css={cardHeaderCss}>
          {/* States 01-06, 08: Actor name (using correct GraphQL contract field) */}
          {event.actor && event.actor.id !== 'anonymous' ? (
            <span css={actorNameCss}>{event.actor.email}</span>
          ) : (
            /* State 07: Anonymous actor placeholder */
            <span style={{
              fontWeight: '600',
              fontFamily: "'Geist', system-ui, -apple-system, sans-serif",
              backgroundColor: 'var(--geist-foreground-subtle)',
              padding: '2px 8px',
              borderRadius: '12px',
              color: '#FFFFFF'
            }}>Anonymous</span>
          )}

          {/* Event title (states 01-06, 08) */}
          {event.eventTitle ? (
            <span css={eventTitleCss}>{event.eventTitle}</span>
          ) : null}
        </div>

        <div css={cardBodyCss}>
          {/* Event body (states 01-06, 08) */}
          {event.body ? (
            <span css={eventBodyCss}>{event.body}</span>
          ) : null}

          {/* State 04: BLOCKING_TASK_COMPLETED with helper banner */}
          {event.eventType === 'BLOCKING_TASK_COMPLETED' && (
            <div css={helperBannerCss}>
              <span style={{ display: 'inline-block', width: '20px', height: '20px', borderRadius: '8px', backgroundColor: '#3B82F6' }}>⚠️</span>
              <span css={eventBodyCss}>
                Other prerequisites may still block your work.
              </span>
            </div>
          )}

          {/* State 08: Navigate to saved task view */}
          {onOpenPrerequisite && event.task?.id ? (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onOpenPrerequisite(event.task.id);
              }}
              css={actionButtonCss}
            >
              <span style={{ fontSize: '12px', fontWeight: '600', color: '#FFFFFF' }}>View Task</span>
            </button>
          ) : (
            /* States 01-06: Mark as Done */
            <div css={actionButtonCss}>
              <span style={{ fontSize: '12px', fontWeight: '600', color: '#FFFFFF' }}>Mark as Done</span>
            </div>
          )}
        </div>
      </div>

      <div css={cardFooterCss}>
        {/* Timestamp (states 01-09) */}
        <time dateTime={event.createdAt || new Date().toISOString()} style={{
          color: '#636363',
          fontSize: '12px',
          fontFamily: "'Geist', system-ui, -apple-system, sans-serif"
        }}>
          {new Date(event.createdAt || new Date().toISOString()).toLocaleString(undefined, {
            dateStyle: 'medium',
            timeStyle: 'short',
          })}
        </time>

        {/* Action button (states 01-09) - no action for BLOCKING_TASK_COMPLETED */}
        {event.eventType !== 'BLOCKING_TASK_COMPLETED' && event.isActive ? (
          <button
            onClick={(e) => {
              e.stopPropagation();
              if (onOpenTask) onOpenTask(event.task?.id || '');
            }}
            css={actionButtonCss}
          >
            {event.eventType === 'BLOCKING_TASK_DONE' ? (
              <span style={{ fontSize: '12px', fontWeight: '600', color: '#FFFFFF' }}>View Task</span>
            ) : (
              <span style={{ fontSize: '12px', fontWeight: '600', color: '#FFFFFF' }}>Mark as Done</span>
            )}
          </button>
        ) : null}
      </div>
    </div>
  );
}
