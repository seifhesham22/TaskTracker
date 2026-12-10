import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { NOT_AUTHENTICATED, hasErrorCode } from '../api/graphql';
import { useBoardRepository } from '../data/BoardRepositoryContext';
import { reportAccessLost } from '../data/projectAccess';
import { accessProblemOf, sameId } from '../domain/access';
import {
  FORECAST_REFRESHED,
  FORECAST_UPDATED,
  UnusableForecastError,
  forecastErrorMessage,
  forecastToday,
  msUntilNextLocalDay,
  sameForecast,
  type ProjectForecast,
} from '../domain/forecast';
import { useForegroundRefresh } from './useForegroundRefresh';

export type ForecastState =
  | { status: 'loading' }
  /** Nothing was ever loaded: no date, no status, only the error and Try again. */
  | { status: 'error'; message: string }
  /**
   * `calculatedAt`: when this answer arrived. `stale`: the last refresh failed, so this is the last
   * answer, with its own time, and the screen says so. `notice`: a refresh brought a different
   * result (or the user asked for one).
   */
  | {
      status: 'ready';
      data: ProjectForecast;
      calculatedAt: Date;
      refreshing: boolean;
      stale: boolean;
      notice: string | null;
    }
  /** The backend says the project isn't there for this user (any more): nothing of it is kept. */
  | { status: 'denied'; revoked: boolean };

/** Why the forecast is asked for again: only a refresh the user asked for always confirms itself. */
type Trigger = 'focus' | 'foreground' | 'day' | 'pull' | 'retry';

/**
 * US-28: one project's finish forecast from the backend's `projectSummary.forecast`. The backend
 * calculates it on each request and doesn't push changes, so it is asked again each time the
 * screen comes into view (back from a task whose dates, status, subtasks or links changed, or a new
 * task), when the app returns to the foreground, when the phone's calendar day changes while the
 * screen is open (the overdue flags depend on it), and on refresh. There is no polling. Only a
 * successful answer replaces what is shown; nothing is ever calculated here.
 *
 * The state belongs to one project: when `projectId` changes, the other project's forecast is
 * never shown, not even while the new one loads.
 */
export function useProjectForecast(projectId: string | undefined) {
  const repository = useBoardRepository();
  const [store, setStore] = useState<{ projectId: string | undefined; state: ForecastState }>({
    projectId,
    state: { status: 'loading' },
  });
  const latest = useRef(0);
  const shown = useRef<string | null>(null);

  const state: ForecastState = store.projectId === projectId ? store.state : { status: 'loading' };

  const read = useCallback(
    (trigger: Trigger) => {
      if (!projectId) return;
      const request = ++latest.current;
      const update = (next: (s: ForecastState) => ForecastState) =>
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
      repository
        .getForecast(projectId, forecastToday())
        .then((data) => {
          // Another project's answer is never shown as this one's.
          if (!sameId(data.projectId, projectId)) throw new UnusableForecastError('Forecast of another project');
          return data;
        })
        .then(
          (data) => {
            if (request !== latest.current) return;
            shown.current = projectId;
            const calculatedAt = new Date();
            update((s) => {
              const changed = s.status === 'ready' && !sameForecast(s.data, data);
              const asked = s.status === 'ready' && (trigger === 'pull' || trigger === 'retry');
              const notice = changed ? FORECAST_UPDATED : asked ? FORECAST_REFRESHED : null;
              return { status: 'ready', data, calculatedAt, refreshing: false, stale: false, notice };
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
            // Never turned into an incomplete or empty forecast: the last answer stays, marked, or the error.
            update((s) =>
              s.status === 'ready'
                ? { ...s, refreshing: false, stale: true, notice: null }
                : { status: 'error', message: forecastErrorMessage(error) },
            );
          },
        );
    },
    [repository, projectId],
  );

  useFocusEffect(
    useCallback(() => {
      read('focus');
      // A new calendar day changes the viewer's `today`: ask once when it starts, not on a timer loop.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const atNextDay = () => {
        timer = setTimeout(() => {
          read('day');
          atNextDay();
        }, msUntilNextLocalDay());
      };
      atNextDay();
      return () => {
        latest.current += 1;
        if (timer) clearTimeout(timer);
      };
    }, [read]),
  );
  useForegroundRefresh(useCallback(() => read('foreground'), [read]));

  const refresh = useCallback(() => read('pull'), [read]);
  const retry = useCallback(() => read('retry'), [read]);

  return { state, refresh, retry };
}
