import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { hasErrorCode, NOT_AUTHENTICATED } from '../api/graphql';
import { useBoardRepository } from '../data/BoardRepositoryContext';
import {
  commentsLoadErrorMessage,
  TASK_COMMENT_PAGE_SIZE,
  taskCommentPostFailure,
  type TaskCommentPage,
} from '../domain/taskComments';
import { useForegroundRefresh } from './useForegroundRefresh';

export type TaskCommentsState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'unavailable' }
  | {
      status: 'ready';
      page: TaskCommentPage;
      refreshing: boolean;
      pageLoading: boolean;
      loadError: string | null;
      postError: string | null;
      posting: boolean;
      sendUncertain: boolean;
    };

type StoredState = { taskId: string | undefined; state: TaskCommentsState };
const loadingState = (): TaskCommentsState => ({ status: 'loading' });

/** Reads the current task's discussion from the backend, opening at its newest page. */
export function useTaskComments(taskId: string | undefined, enabled: boolean, onUnavailable: () => void) {
  const repository = useBoardRepository();
  const [stored, setStored] = useState<StoredState>({ taskId, state: loadingState() });
  const latest = useRef(0);
  const activeTaskId = useRef(taskId);
  activeTaskId.current = taskId;
  const postInFlight = useRef(false);
  const unavailableCallback = useRef(onUnavailable);
  useEffect(() => {
    unavailableCallback.current = onUnavailable;
  }, [onUnavailable]);

  // A route that changes task IDs must never paint the previous task's discussion in the interim.
  const state = stored.taskId === taskId ? stored.state : loadingState();
  const update = useCallback((forTask: string, change: (current: TaskCommentsState) => TaskCommentsState) => {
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

  const readLatest = useCallback(async (forTask: string, explicitRefresh: boolean, initial: boolean) => {
    const request = ++latest.current;
    update(forTask, (current) =>
      current.status === 'ready'
        ? { ...current, refreshing: true, loadError: null }
        : initial || current.status === 'error'
          ? loadingState()
          : current,
    );
    try {
      const first = await repository.getTaskComments(forTask, 1, TASK_COMMENT_PAGE_SIZE);
      let page = first;
      if (first.totalPages > 1) page = await repository.getTaskComments(forTask, first.totalPages, TASK_COMMENT_PAGE_SIZE);
      if (request !== latest.current) return;
      update(forTask, (current) => ({
        status: 'ready',
        page,
        refreshing: false,
        pageLoading: false,
        loadError: null,
        postError: current.status === 'ready' ? current.postError : null,
        posting: current.status === 'ready' ? current.posting : false,
        sendUncertain: current.status === 'ready' && !explicitRefresh ? current.sendUncertain : false,
      }));
    } catch (error) {
      if (request !== latest.current) return;
      if (hasErrorCode(error, 'NOT_FOUND')) {
        markUnavailable(forTask, request);
      } else if (hasErrorCode(error, NOT_AUTHENTICATED)) {
        update(forTask, () => loadingState());
      } else {
        update(forTask, (current) =>
          current.status === 'ready'
            ? { ...current, refreshing: false, pageLoading: false, loadError: commentsLoadErrorMessage(error) }
            : { status: 'error', message: commentsLoadErrorMessage(error) },
        );
      }
    }
  }, [markUnavailable, repository, update]);

  const readPage = useCallback(async (forTask: string, pageNumber: number) => {
    const request = ++latest.current;
    update(forTask, (current) => current.status === 'ready' ? { ...current, pageLoading: true, loadError: null } : current);
    try {
      const page = await repository.getTaskComments(forTask, pageNumber, TASK_COMMENT_PAGE_SIZE);
      if (request !== latest.current) return;
      update(forTask, (current) => current.status === 'ready'
        ? { ...current, page, pageLoading: false, loadError: null }
        : { status: 'ready', page, refreshing: false, pageLoading: false, loadError: null, postError: null, posting: false, sendUncertain: false });
    } catch (error) {
      if (request !== latest.current) return;
      if (hasErrorCode(error, 'NOT_FOUND')) markUnavailable(forTask, request);
      else if (hasErrorCode(error, NOT_AUTHENTICATED)) update(forTask, () => loadingState());
      else update(forTask, (current) => current.status === 'ready'
        ? { ...current, pageLoading: false, loadError: commentsLoadErrorMessage(error) }
        : { status: 'error', message: commentsLoadErrorMessage(error) });
    }
  }, [markUnavailable, repository, update]);

  useFocusEffect(useCallback(() => {
    if (!enabled || !taskId) return;
    void readLatest(taskId, false, true);
    return () => { latest.current += 1; };
  }, [enabled, readLatest, taskId]));
  useForegroundRefresh(useCallback(() => {
    if (enabled && taskId) void readLatest(taskId, false, false);
  }, [enabled, readLatest, taskId]));

  const refresh = useCallback(() => {
    if (enabled && taskId) void readLatest(taskId, true, false);
  }, [enabled, readLatest, taskId]);

  const goToPage = useCallback((page: number) => {
    if (enabled && taskId) void readPage(taskId, page);
  }, [enabled, readPage, taskId]);

  const post = useCallback(async (body: string): Promise<boolean> => {
    if (!taskId || !enabled || postInFlight.current || (state.status === 'ready' && state.sendUncertain)) return false;
    postInFlight.current = true;
    update(taskId, (current) => current.status === 'ready'
      ? { ...current, posting: true, postError: null }
      : current);
    try {
      const saved = await repository.addTaskComment(taskId, body);
      // If the route parameters changed while the mutation was in flight, its response belongs to
      // the old task and must not replace the new task's state.
      if (activeTaskId.current !== taskId) return true;
      const request = ++latest.current;
      update(taskId, (current) => {
        if (current.status !== 'ready') return current;
        const nextCount = current.page.totalCount + (current.page.items.some((item) => item.id === saved.id) ? 0 : 1);
        const nextPage = Math.max(1, Math.ceil(nextCount / current.page.pageSize));
        const items = current.page.page === nextPage
          ? [...current.page.items.filter((item) => item.id !== saved.id), saved]
          : [saved];
        return {
          ...current,
          page: {
            ...current.page,
            items,
            totalCount: nextCount,
            totalPages: Math.max(current.page.totalPages, nextPage),
            page: nextPage,
            hasPreviousPage: nextPage > 1,
            hasNextPage: false,
          },
          refreshing: true,
          pageLoading: false,
          loadError: null,
          postError: null,
          posting: false,
        };
      });

      // The response is authoritative and visible immediately. Read page 1 for fresh metadata,
      // then the last page, so concurrent posts cannot leave us on an outdated page number.
      void (async () => {
        try {
          const first = await repository.getTaskComments(taskId, 1, TASK_COMMENT_PAGE_SIZE);
          const page = first.totalPages > 1
            ? await repository.getTaskComments(taskId, first.totalPages, TASK_COMMENT_PAGE_SIZE)
            : first;
          if (request === latest.current) {
            update(taskId, () => ({
              status: 'ready',
              page: page.items.some((item) => item.id === saved.id)
                ? page
                : { ...page, items: [...page.items, saved] },
              refreshing: false,
              pageLoading: false,
              loadError: null,
              postError: null,
              posting: false,
              sendUncertain: false,
            }));
          }
        } catch (error) {
          if (request === latest.current) {
            if (hasErrorCode(error, 'NOT_FOUND')) markUnavailable(taskId, request);
            else if (hasErrorCode(error, NOT_AUTHENTICATED)) update(taskId, () => loadingState());
            else update(taskId, (current) => current.status === 'ready'
              ? { ...current, refreshing: false, loadError: commentsLoadErrorMessage(error) }
              : current);
          }
        }
      })();
      return true;
    } catch (error) {
      const failure = taskCommentPostFailure(error);
      if (failure.kind === 'unavailable') {
        const request = ++latest.current;
        markUnavailable(taskId, request);
      } else if (failure.kind === 'expired') {
        update(taskId, () => loadingState());
      } else {
        update(taskId, (current) => current.status === 'ready'
          ? {
              ...current,
              posting: false,
              postError: failure.message,
              sendUncertain: failure.kind === 'uncertain',
            }
          : current);
      }
      return false;
    } finally {
      postInFlight.current = false;
    }
  }, [enabled, markUnavailable, repository, state, taskId, update]);

  return { state, refresh, goToPage, post };
}

