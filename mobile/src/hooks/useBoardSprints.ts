import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';

import { sprintWorkspaceRequest, sprintErrorMessage, type SprintWorkspace } from '../api/sprints';
import { useForegroundRefresh } from './useForegroundRefresh';

export type BoardSprintsState =
  | { status: 'loading'; boardId: string }
  | { status: 'error'; boardId: string; message: string }
  | { status: 'ready'; boardId: string; workspace: SprintWorkspace; refreshing: boolean };

export function useBoardSprints(boardId: string) {
  const [storedState, setStoredState] = useState<BoardSprintsState>({ status: 'loading', boardId });
  const latest = useRef(0);

  const load = useCallback(async (quiet = false): Promise<SprintWorkspace | null> => {
    const request = ++latest.current;
    setStoredState((current) =>
      quiet && current.status === 'ready' && current.boardId === boardId
        ? { ...current, refreshing: true }
        : { status: 'loading', boardId },
    );
    try {
      const workspace = await sprintWorkspaceRequest(boardId);
      if (request !== latest.current) return null;
      setStoredState({ status: 'ready', boardId, workspace, refreshing: false });
      return workspace;
    } catch (error) {
      if (request !== latest.current) return null;
      const message = sprintErrorMessage(error);
      setStoredState({ status: 'error', boardId, message });
      return null;
    }
  }, [boardId]);

  useFocusEffect(
    useCallback(() => {
      void load();
      return () => { latest.current += 1; };
    }, [load]),
  );

  const refresh = useCallback(() => load(true), [load]);
  useForegroundRefresh(refresh);

  // Never render a prior board's data during a route parameter change.
  const state = storedState.boardId === boardId ? storedState : { status: 'loading' as const, boardId };
  return { state, retry: () => load(), refresh };
}
