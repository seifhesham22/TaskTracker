import { useNavigation, useRouter } from 'expo-router';
import { useCallback } from 'react';

const DETAILS_ROUTE = 'tasks/[taskId]/index';

type StackRoute = { key: string; name: string; params?: Record<string, unknown> };
type StackState = { index: number; routes: StackRoute[] };

const sameId = (a: unknown, b: string) => typeof a === 'string' && a.toLowerCase() === b.toLowerCase();

/**
 * The notes the parent's details screen shows; setting one clears the others. The value is a new
 * token each time, so the parent can tell one save from the next of the same subtask.
 */
export type ParentNotice = 'subtaskSaved' | 'subtaskDeleted';
const NOTICES = {
  updated: undefined,
  created: undefined,
  subtaskSaved: undefined,
  subtaskDeleted: undefined,
  savedSubtaskId: undefined,
  deletedSubtaskId: undefined,
};
let tokens = 0;
const nextToken = () => `${Date.now().toString(36)}-${++tokens}`;

/**
 * `deletedSubtaskId`: the id the backend confirmed it deleted (`deleteSubtask.deletedTaskId`), so
 * the parent can drop it from a completion refusal it is still showing.
 * `savedSubtaskId`: the subtask just saved, whose row gets screen-reader focus on the parent.
 */
export type ParentNoticeParams = { deletedSubtaskId?: string; savedSubtaskId?: string };

/**
 * US-14: back to the parent's details after a subtask was saved or deleted, with its note.
 *
 * `router.dismissTo` matches a screen by route only, and the subtask's own details use the same
 * route as its parent's, so it would stop there. This finds the parent's details in the stack by
 * the parent's id and goes back to exactly that screen, which reads the parent and its subtasks
 * from the backend as it comes into view. When the parent isn't in the stack (the subtask was
 * opened from a link), the subtask's screens are closed and the parent opens in their place.
 */
export function useReturnToParent(subtaskId: string) {
  const navigation = useNavigation();
  const router = useRouter();

  return useCallback(
    (parentId: string, boardId: string, notice: ParentNotice, extra: ParentNoticeParams = {}) => {
      const token = nextToken();
      const state = navigation.getState() as StackState | undefined;
      const routes = state ? state.routes.slice(0, state.index + 1) : [];
      const current = routes.length - 1;

      let parentIndex = -1;
      for (let i = current - 1; i >= 0; i--) {
        if (routes[i].name === DETAILS_ROUTE && sameId(routes[i].params?.taskId, parentId)) {
          parentIndex = i;
          break;
        }
      }

      if (parentIndex >= 0) {
        // The note goes on the parent's screen before the screens above it close.
        navigation.dispatch({
          type: 'SET_PARAMS',
          payload: { params: { ...NOTICES, [notice]: token, ...extra } },
          source: routes[parentIndex].key,
        });
        router.dismiss(current - parentIndex);
        return;
      }

      // The subtask's own screens on top (its details, Edit subtask, Delete subtask) all close.
      let ownScreens = 0;
      for (let i = current; i >= 0 && sameId(routes[i].params?.taskId, subtaskId); i--) ownScreens++;
      if (ownScreens > 1) router.dismiss(ownScreens - 1);
      router.replace({ pathname: '/tasks/[taskId]', params: { taskId: parentId, boardId, [notice]: token, ...extra } });
    },
    [navigation, router, subtaskId],
  );
}
