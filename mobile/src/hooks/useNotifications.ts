import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { ApiError, ConfigurationError } from '../api/client';
import { hasErrorCode, NetworkError, NOT_AUTHENTICATED } from '../api/graphql';
import { notificationsRequest } from '../api/notifications';
import {
  NOTIFICATIONS_PAGE_SIZE,
  toNotificationPage,
  uniqueNotifications,
  type NotificationPage,
} from '../domain/notifications';
import { useForegroundRefresh } from './useForegroundRefresh';

export type NotificationsState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | {
      status: 'ready';
      page: NotificationPage;
      refreshing: boolean;
      pageLoading: boolean;
      refreshFailed: boolean;
      pageError: string | null;
      notice: string | null;
    };

type Trigger = 'focus' | 'foreground' | 'manual' | 'page';

export function notificationsErrorMessage(error: unknown): string {
  if (error instanceof ConfigurationError) return error.message;
  if (hasErrorCode(error, NOT_AUTHENTICATED)) return 'Your session expired. Log in again to see notifications.';
  if (error instanceof NetworkError || error instanceof ApiError) return 'Couldn’t load notifications. Check your connection and try again.';
  return error instanceof Error && error.message ? error.message : 'Couldn’t load notifications. Try again.';
}

/** Loads one backend page at a time; refresh always replaces it from page 1. */
export function useNotifications() {
  const [state, setState] = useState<NotificationsState>({ status: 'loading' });
  const latest = useRef(0);

  const readPage = useCallback(async (requestedPage: number, trigger: Trigger) => {
    const request = ++latest.current;
    setState((current) => current.status === 'ready'
      ? {
          ...current,
          refreshing: trigger !== 'page',
          pageLoading: trigger === 'page',
          refreshFailed: trigger === 'page' ? current.refreshFailed : false,
          pageError: null,
          notice: null,
        }
      : { status: 'loading' });

    try {
      let result = await notificationsRequest(requestedPage, NOTIFICATIONS_PAGE_SIZE);
      // A new inbox item can shift page boundaries. If the requested page is now past the end,
      // move to the last real page instead of presenting it as an empty inbox.
      const actualPage = result.totalPages === 0 ? 1 : Math.min(requestedPage, result.totalPages);
      if (actualPage !== requestedPage) result = await notificationsRequest(actualPage, NOTIFICATIONS_PAGE_SIZE);
      if (request !== latest.current) return;

      const page = toNotificationPage(result);
      page.items = uniqueNotifications(page.items);
      setState({
        status: 'ready',
        page,
        refreshing: false,
        pageLoading: false,
        refreshFailed: false,
        pageError: null,
        notice: trigger === 'manual' ? 'Notifications refreshed' : null,
      });
    } catch (error) {
      if (request !== latest.current) return;
      const message = notificationsErrorMessage(error);
      if (hasErrorCode(error, NOT_AUTHENTICATED)) {
        setState({ status: 'error', message });
        return;
      }
      setState((current) => current.status === 'ready'
        ? trigger === 'page'
          ? { ...current, refreshing: false, pageLoading: false, pageError: message }
          : { ...current, refreshing: false, refreshFailed: true, pageError: null, notice: null }
        : { status: 'error', message });
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void readPage(1, 'focus');
    return () => { latest.current += 1; };
  }, [readPage]));

  useForegroundRefresh(useCallback(() => {
    void readPage(1, 'foreground');
  }, [readPage]));

  const refresh = useCallback(() => { void readPage(1, 'manual'); }, [readPage]);
  const retry = useCallback(() => { void readPage(1, 'manual'); }, [readPage]);
  const goToPage = useCallback((page: number) => {
    if (state.status !== 'ready' || page < 1 || page > state.page.totalPages || page === state.page.page) return;
    void readPage(page, 'page');
  }, [readPage, state]);

  return { state, refresh, retry, goToPage };
}
