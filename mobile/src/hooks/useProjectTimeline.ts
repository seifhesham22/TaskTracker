import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { NOT_AUTHENTICATED, hasErrorCode } from '../api/graphql';
import { useBoardRepository } from '../data/BoardRepositoryContext';
import { reportAccessLost } from '../data/projectAccess';
import { accessProblemOf } from '../domain/access';
import { TIMELINE_REFRESHED, sameTimeline, timelineErrorMessage, type ProjectTimeline } from '../domain/timeline';
import { useForegroundRefresh } from './useForegroundRefresh';

export type TimelineState =
  | { status: 'loading' }
  /** Nothing was ever loaded: no task is shown, only the error and Try again. */
  | { status: 'error'; message: string }
  /**
   * `stale`: the last refresh failed, so this is the last saved schedule loaded, and the screen says
   * so. `notice`: a refresh brought new saved dates (or the user asked for it), as in the design.
   */
  | { status: 'ready'; data: ProjectTimeline; refreshing: boolean; stale: boolean; notice: string | null }
  /** The backend says the project isn't there for this user (any more): nothing of it is kept. */
  | { status: 'denied'; revoked: boolean };

/** Why the schedule is read again: only a refresh the user asked for always confirms itself. */
type Trigger = 'focus' | 'foreground' | 'pull' | 'retry';

/**
 * US-21: one project's schedule from the backend's `schedule` query. The backend doesn't push
 * changes, so it is read again each time the screen comes into view (back from a task whose dates,
 * status or links changed, or a new task), when the app returns to the foreground, and on
 * pull-to-refresh. There is no polling. Only a successful answer replaces what is shown.
 *
 * The state belongs to one project: when `projectId` changes, the other project's tasks are never
 * shown, not even while the new one loads.
 */
export function useProjectTimeline(projectId: string | undefined) {
  const repository = useBoardRepository();
  const [store, setStore] = useState<{ projectId: string | undefined; state: TimelineState }>({
    projectId,
    state: { status: 'loading' },
  });
  const latest = useRef(0);
  const shown = useRef<string | null>(null);

  const state: TimelineState = store.projectId === projectId ? store.state : { status: 'loading' };

  const read = useCallback(
    (trigger: Trigger) => {
      if (!projectId) return;
      const request = ++latest.current;
      const update = (next: (s: TimelineState) => TimelineState) =>
        setStore((current) => ({
          projectId,
          state: next(current.projectId === projectId ? current.state : { status: 'loading' }),
        }));
      update((s) =>
        s.status === 'ready'
          ? { ...s, refreshing: true, notice: null }
          : s.status === 'error' || trigger === 'retry'
            ? { status: 'loading' }
            : s,
      );
      repository.getSchedule(projectId).then(
        (data) => {
          if (request !== latest.current) return;
          shown.current = projectId;
          update((s) => {
            const changed = s.status === 'ready' && !sameTimeline(s.data, data);
            const confirm = s.status === 'ready' && (changed || trigger === 'pull');
            return { status: 'ready', data, refreshing: false, stale: false, notice: confirm ? TIMELINE_REFRESHED : null };
          });
        },
        (error: unknown) => {
          if (request !== latest.current) return;
          if (accessProblemOf(error) === 'denied') {
            const revoked = shown.current === projectId;
            update(() => ({ status: 'denied', revoked }));
            if (revoked) reportAccessLost(projectId);
            return;
          }
          // An expired session is signing the user out: show nothing of the project meanwhile.
          if (hasErrorCode(error, NOT_AUTHENTICATED)) {
            update(() => ({ status: 'loading' }));
            return;
          }
          update((s) =>
            s.status === 'ready'
              ? { ...s, refreshing: false, stale: true, notice: null }
              : { status: 'error', message: timelineErrorMessage(error) },
          );
        },
      );
    },
    [repository, projectId],
  );

  useFocusEffect(
    useCallback(() => {
      read('focus');
      return () => {
        latest.current += 1;
      };
    }, [read]),
  );
  useForegroundRefresh(useCallback(() => read('foreground'), [read]));

  const refresh = useCallback(() => read('pull'), [read]);
  const retry = useCallback(() => read('retry'), [read]);
  const dismissNotice = useCallback(
    () =>
      setStore((current) =>
        current.state.status === 'ready' && current.state.notice
          ? { ...current, state: { ...current.state, notice: null } }
          : current,
      ),
    [],
  );

  return { state, refresh, retry, dismissNotice };
}
