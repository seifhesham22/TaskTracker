import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { hasErrorCode, NOT_AUTHENTICATED } from '../api/graphql';
import { taskHistoryRequest } from '../api/taskHistory';
import {
  TASK_HISTORY_PAGE_SIZE,
  toTaskHistoryPage,
  uniqueTaskHistoryEntries,
  type TaskHistoryPage,
} from '../domain/taskHistory';
import { useForegroundRefresh } from './useForegroundRefresh';

export type TaskHistoryState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'unavailable' }
  | { status: 'ready'; page: TaskHistoryPage; refreshing: boolean; pageLoading: boolean; loadError: string | null };

type StoredState = { taskId: string | undefined; state: TaskHistoryState };
const loadingState = (): TaskHistoryState => ({ status: 'loading' });
const loadFailureMessage = () => 'Couldn’t load history. Try again.';

/** Reads one server page of the task’s immutable saved changes. */
export function useTaskHistory(taskId: string | undefined, enabled: boolean, onUnavailable: () => void) {
  const [stored, setStored] = useState<StoredState>({ taskId, state: loadingState() });
  const latest = useRef(0);
  const unavailableCallback = useRef(onUnavailable);

  useEffect(() => {
    unavailableCallback.current = onUnavailable;
  }, [onUnavailable]);

  // Never show a previous task’s history while route parameters are changing.
  const state = stored.taskId === taskId ? stored.state : loadingState();
  const update = useCallback((forTask: string, change: (current: TaskHistoryState) => TaskHistoryState) => {
    setStored((current) => ({
      taskId: forTask,
      state: change(current.taskId === forTask ? current.state : loadingState()),
    }));
  }, []);

  const markUnavailable = useCallback((forTask: string, request: number) => {
    if (request !== latest.current) return;
    update(forTask, () => ({ status: 'unavailable' }));
    unavailableCallback.current();
  }, [update]);

  const readPage = useCallback(async (forTask: string, requestedPage: number, initial: boolean) => {
    const request = ++latest.current;
    const pageNumber = Math.max(1, Math.floor(requestedPage));
    update(forTask, (current) => current.status === 'ready'
      ? { ...current, refreshing: !initial, pageLoading: !initial, loadError: null }
      : initial || current.status === 'error'
        ? loadingState()
        : current);

    try {
      let response = await taskHistoryRequest(forTask, pageNumber, TASK_HISTORY_PAGE_SIZE);
      // Another change can shift a page while the screen is open. If this page disappeared,
      // read the last page reported by the backend (or accept its empty-history snapshot).
      if (response.totalPages > 0 && pageNumber > response.totalPages) {
        response = await taskHistoryRequest(forTask, response.totalPages, TASK_HISTORY_PAGE_SIZE);
      }
      if (request !== latest.current) return;
      const page = toTaskHistoryPage(response);
      page.items = uniqueTaskHistoryEntries(page.items);
      update(forTask, (current) => ({
        status: 'ready',
        page,
        refreshing: false,
        pageLoading: false,
        loadError: current.status === 'ready' ? current.loadError : null,
      }));
    } catch (error) {
      if (request !== latest.current) return;
      if (hasErrorCode(error, 'NOT_FOUND')) {
        markUnavailable(forTask, request);
      } else if (hasErrorCode(error, NOT_AUTHENTICATED)) {
        update(forTask, () => loadingState());
      } else {
        update(forTask, (current) => current.status === 'ready'
          ? { ...current, refreshing: false, pageLoading: false, loadError: loadFailureMessage() }
          : { status: 'error', message: loadFailureMessage() });
      }
    }
  }, [markUnavailable, update]);

  useFocusEffect(useCallback(() => {
    if (!enabled || !taskId) return;
    void readPage(taskId, 1, true);
    return () => { latest.current += 1; };
  }, [enabled, readPage, taskId]));

  useForegroundRefresh(useCallback(() => {
    if (enabled && taskId) void readPage(taskId, 1, false);
  }, [enabled, readPage, taskId]));

  const refresh = useCallback(() => {
    if (enabled && taskId) void readPage(taskId, 1, false);
  }, [enabled, readPage, taskId]);

  const goToPage = useCallback((page: number) => {
    if (enabled && taskId) void readPage(taskId, page, false);
  }, [enabled, readPage, taskId]);

  return { state, refresh, goToPage };
}
