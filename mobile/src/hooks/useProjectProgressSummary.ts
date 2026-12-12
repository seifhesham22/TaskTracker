import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { NOT_AUTHENTICATED, hasErrorCode } from '../api/graphql';
import { useBoardRepository } from '../data/BoardRepositoryContext';
import { reportAccessLost } from '../data/projectAccess';
import { accessProblemOf, sameId } from '../domain/access';
import {
  PROJECT_SUMMARY_REFRESHED,
  PROJECT_SUMMARY_UPDATED,
  sameProjectProgress,
  type ProjectProgressSummary,
} from '../domain/projectSummary';
import { useForegroundRefresh } from './useForegroundRefresh';

export type ProjectProgressSummaryState =
  | { status: 'loading' }
  | { status: 'error'; error: unknown }
  | { status: 'denied'; revoked: boolean }
  | {
      status: 'ready';
      data: ProjectProgressSummary;
      refreshing: boolean;
      stale: boolean;
      notice: string | null;
    };

type Trigger = 'focus' | 'foreground' | 'pull' | 'retry';

/** Reads the backend's whole-project totals when opened, refocused, foregrounded, or refreshed. */
export function useProjectProgressSummary(projectId: string | undefined) {
  const repository = useBoardRepository();
  const [store, setStore] = useState<{ projectId: string | undefined; state: ProjectProgressSummaryState }>({
    projectId,
    state: { status: 'loading' },
  });
  const latest = useRef(0);
  const shown = useRef(new Set<string>());
  const state = store.projectId === projectId ? store.state : ({ status: 'loading' } as const);

  const read = useCallback(
    (trigger: Trigger) => {
      if (!projectId) return;
      const request = ++latest.current;
      const update = (next: (current: ProjectProgressSummaryState) => ProjectProgressSummaryState) =>
        setStore((current) => ({
          projectId,
          state: next(current.projectId === projectId ? current.state : { status: 'loading' }),
        }));

      update((current) =>
        current.status === 'ready'
          ? { ...current, refreshing: true, notice: null }
          : current.status === 'error' || trigger === 'retry'
            ? { status: 'loading' }
            : current,
      );

      repository
        .getProjectSummary(projectId)
        .then((data) => {
          if (!sameId(data.projectId, projectId)) throw new Error('The server returned a summary for another project.');
          return data;
        })
        .then(
          (data) => {
            if (request !== latest.current) return;
            shown.current.add(projectId.toLowerCase());
            update((current) => {
              const changed = current.status === 'ready' && !sameProjectProgress(current.data, data);
              const asked = current.status === 'ready' && (trigger === 'pull' || trigger === 'retry');
              const notice = changed ? PROJECT_SUMMARY_UPDATED : asked ? PROJECT_SUMMARY_REFRESHED : null;
              return { status: 'ready', data, refreshing: false, stale: false, notice };
            });
          },
          (error: unknown) => {
            if (request !== latest.current) return;
            if (accessProblemOf(error) === 'denied') {
              const revoked = shown.current.has(projectId.toLowerCase());
              update(() => ({ status: 'denied', revoked }));
              if (revoked) reportAccessLost(projectId);
              return;
            }
            // The GraphQL client handles an expired token through the existing sign-out flow.
            if (hasErrorCode(error, NOT_AUTHENTICATED)) {
              update(() => ({ status: 'loading' }));
              return;
            }
            update((current) =>
              current.status === 'ready'
                ? { ...current, refreshing: false, stale: true, notice: null }
                : { status: 'error', error },
            );
          },
        );
    },
    [projectId, repository],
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
  return { state, refresh, retry };
}
