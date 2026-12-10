import type { HttpClient } from '../HttpClient';

/**
 * Notification types - matches the GraphQL contract
 */

export type NotificationType =
  | 'TASK_ASSIGNED'
  | 'TASK_UNASSIGNED'
  | 'BLOCKING_TASK_DONE'
  | 'BLOCKED_TASK_STARTED'
  | 'TASK_DATES_CHANGED'
  | 'SPRINT_ADDED'
  | 'SPRINT_REMOVED'
  | 'SPRINT_CLOSED'
  | 'BOARD_CREATED';

export interface User {
  readonly id: string; // UUID
  readonly email: string;
}

/**
 * Information about the task that a notification is about.
 * Nullable when the user can't open the task (project deleted, member removed, etc.).
 */
export interface NotificationTask {
  readonly id: string; // UUID
  readonly readableId: string; // e.g., "TES-4"
  readonly title: string;
  readonly projectId: string; // UUID
  readonly projectName: string;
  readonly boardId: string; // UUID
}

/**
 * A date change inside a TASK_DATES_CHANGED notification.
 * field is START_DATE or DUE_DATE. oldDate and newDate are midnight UTC days,
 * null when the date wasn't set (show "Not set").
 */
export interface NotificationDateChange {
  readonly field: 'START_DATE' | 'DUE_DATE';
  readonly oldDate?: string; // ISO 8601 UTC day at midnight, or null
  readonly newDate?: string; // ISO 8601 UTC day at midnight, or null
}

/**
 * One notification entry.
 */
export interface Notification {
  readonly id: string; // UUID
  readonly type: NotificationType;
  readonly createdAt: string; // ISO 8601 UTC datetime
  readonly actor?: User | null; // nullable: shows who made the change, or null
  readonly task?: NotificationTask | null; // nullable: see Access to the task in contract
  readonly dateChanges: NotificationDateChange[]; // always has array, but can be empty
}

/**
 * A page of notifications.
 */
export interface NotificationPage {
  readonly items: readonly Notification[];
  readonly totalCount: number;
  readonly totalPages: number;
  readonly hasNextPage: boolean;
  readonly hasPreviousPage: boolean;
  page: number;
  pageSize: number;
}

/**
 * Errors that can occur when fetching notifications.
 */
export class NotificationError extends Error {
  readonly code?: string;
  readonly extensions?: {
    code?: string;
  };

  constructor(message: string, code?: string) {
    super(message);
    this.name = 'NotificationError';
    this.code = code;
  }
}

/**
 * Service class for fetching user notifications.
 */
export class NotificationService {
  private readonly client: HttpClient;

  constructor(client: HttpClient) {
    this.client = client;
  }

  /**
   * Fetch a page of the logged-in user's notifications.
   * @param page - Page number, from 1 (default: 1)
   * @param pageSize - Number of items per page, from 1 to 100 (default: 20)
   * @returns A page of notifications with pagination metadata
   */
  async fetchNotifications(
    page?: number,
    pageSize?: number,
  ): Promise<NotificationPage> {
    const p = page ?? 1;
    const ps = pageSize ?? 20;

    if (p < 1 || ps < 1 || ps > 100) {
      throw new NotificationError(
        'Page must be 1 or more, and page size must be between 1 and 100.',
        'BAD_USER_INPUT',
      );
    }

    const result = await this.client.get('/notifications', {
      query: {
        page: p,
        pageSize: ps,
      },
    });

    return this.normalizeResult(result);
  }

  /**
   * Normalizes the raw API response to our TypeScript types.
   * Handles nullable actor, task, and dateChanges arrays.
   */
  private normalizeResult(raw: unknown): NotificationPage {
    const data = raw as Record<string, unknown>;

    // Ensure we have valid array for items (GraphQL always returns an array)
    const rawItems = Array.isArray(data.items) ? data.items : [];

    // Normalize each notification
    const items: Notification[] = rawItems.map((item) => {
      const rawNotification = item as Record<string, unknown>;

      // Handle nullable actor
      const actorRaw = rawNotification.actor;
      const actor: User | null =
        actorRaw === null || actorRaw === undefined
          ? null
          : typeof actorRaw === 'object' && actorRaw !== null
            ? {
                id: String(actorRaw.id),
                email: String(actorRaw.email),
              }
            : null;

      // Handle nullable task
      const taskRaw = rawNotification.task;
      const task: NotificationTask | null =
        taskRaw === null || taskRaw === undefined
          ? null
          : typeof taskRaw === 'object' && taskRaw !== null
            ? {
                id: String(taskRaw.id),
                readableId: String(taskRaw.readableId),
                title: String(taskRaw.title),
                projectId: String(taskRaw.projectId),
                projectName: String(taskRaw.projectName),
                boardId: String(taskRaw.boardId),
              }
            : null;

      // Handle dateChanges array (always present, but can be empty)
      const rawDateChanges = rawNotification.dateChanges || [];
      const dateChanges: NotificationDateChange[] = Array.isArray(rawDateChanges)
        ? rawDateChanges.map((dc) => {
            const rawDateChange = dc as Record<string, unknown>;
            return {
              field: String(rawDateChange.field),
              oldDate: rawDateChange.oldDate || null,
              newDate: rawDateChange.newDate || null,
            };
          })
        : [];

      return {
        id: String(item.id),
        type: item.type as NotificationType,
        createdAt: String(item.createdAt),
        actor,
        task,
        dateChanges,
      };
    });

    // Convert pagination metadata
    const result: NotificationPage = {
      items,
      totalCount: Number(data.totalCount ?? 0),
      totalPages: Number(data.totalPages ?? 0),
      hasNextPage: Boolean(data.hasNextPage),
      hasPreviousPage: Boolean(data.hasPreviousPage),
      page: Number(data.page ?? 1),
      pageSize: Number(data.pageSize ?? 20),
    };

    return result;
  }

  /**
   * Helper to deduplicate notifications by ID.
   * Use this when combining notifications from multiple sources or after pagination.
   * Returns notifications sorted by createdAt (newest first).
   */
  static deduplicateByNotificationId(
    notifications: readonly Notification[],
  ): Notification[] {
    const seenIds = new Set<string>();
    const result: Notification[] = [];

    for (const notification of notifications) {
      if (!seenIds.has(notification.id)) {
        seenIds.add(notification.id);
        result.push(notification);
      }
    }

    // Sort by createdAt descending (newest first)
    return result.sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }
}
