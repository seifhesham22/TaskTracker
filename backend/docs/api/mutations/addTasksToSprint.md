# addTasksToSprint

Puts tasks from the backlog into a sprint. This is sprint planning: the user selects tasks and they become the sprint's plan.

The response is the [`Sprint`](../types.md#sprint) with its `tasks` and `totalStoryPoints`, so the app can show the plan and its total straight away.

**Needs a token**: send `Authorization: Bearer <accessToken>` (see [Authentication](../README.md#authentication)).

**Writers and the owner**: the user in the token must be a `WRITER` or the `OWNER` of the sprint's project. A `READER` gets `AUTH_NOT_AUTHORIZED`. For anyone who isn't a member, the sprint doesn't seem to exist (`NOT_FOUND`). See [Project access](../README.md#project-access). Creating and closing a sprint stays with the owner.

[Back to the API index](../README.md)

## Planning a sprint

A sprint belongs to one board. Putting a task into a sprint doesn't move it: the task stays on its board, in its column. It only gets the sprint's id in `sprintId`.

1. The owner creates the sprint on a board with [`createSprint`](createSprint.md).
2. Tasks get their story points with [`updateTask`](updateTask.md) (`storyPoints`).
3. The planning screen lists the board's tasks that aren't in a sprint with [`backlog`](../queries/backlog.md) and `where: { boardId: { eq: "<board id>" }, sprintId: { eq: null } }`, in backlog order, in pages.
4. The user selects tasks and the app calls `addTasksToSprint` with their ids.
5. A task is taken out again with [`removeTasksFromSprint`](removeTasksFromSprint.md); it goes back to the backlog.
6. The board screen shows the sprint's tasks in their columns with [`tasks`](../queries/tasks.md) and `where: { sprintId: { eq: "<sprint id>" } }`. The board's sprints, with their `tasks` and `totalStoryPoints`, come from `sprints` in [`board`](../queries/board.md); any member can read them.
7. At the end, the owner closes the sprint with [`closeSprint`](closeSprint.md).

## Rules

- **Same board.** Every task must be on the sprint's board. Any task can be added, subtasks included: every task is a normal task.
- **One open sprint at a time.** A task that is already in another open sprint is refused: remove it from that sprint first. A finished task that stayed in a closed sprint can be added to a new sprint; the closed sprint's `finishedTasks` keep showing it.
- **Open sprints only.** The tasks of a closed sprint can't change.
- **All or nothing.** Every task is checked before anything is saved. If one task is refused, none is added.
- A task that is already in this sprint, or is sent twice, is fine: it is in the sprint once.
- From 1 to 100 task ids in one request.
- Nothing else about a task changes: not its status, column, place in the backlog, assignees or dates.
- Two requests at the same moment can't put one task into two sprints: one succeeds, the other gets the "already in sprint" error.

## Story points total

`totalStoryPoints` is the sum of the `storyPoints` of the sprint's `tasks`. The server adds them up from the saved story points each time the sprint is read, so it is always the current total.

- A task without story points counts as 0. To show "not estimated", look for `storyPoints: null` in `tasks`.
- Each task counts once: a task is in at most one sprint.

## Input

| Field      | Type        | Required | Notes |
| ---------- | ----------- | -------- | ----- |
| `sprintId` | `UUID!`     | yes      | An open sprint |
| `taskIds`  | `[UUID!]!`  | yes      | 1 to 100 ids of tasks on the sprint's board |

## Returns

The [`Sprint`](../types.md#sprint), with `tasks` in backlog order.

## Example

```graphql
mutation {
  addTasksToSprint(
    input: {
      sprintId: "01a24a10-6c2e-7d41-9b8f-3e5a7c9d1f20"
      taskIds: ["01a18766-8315-7c9c-90fd-5657de973481", "01a18766-8320-7a1b-9c3d-4e5f60718293"]
    }
  ) {
    id
    name
    totalStoryPoints
    tasks {
      readableId
      title
      storyPoints
    }
  }
}
```

## Response

```json
{
  "data": {
    "addTasksToSprint": {
      "id": "01a24a10-6c2e-7d41-9b8f-3e5a7c9d1f20",
      "name": "Sprint 3",
      "totalStoryPoints": 8,
      "tasks": [
        { "readableId": "TES-2", "title": "Build login page", "storyPoints": 5 },
        { "readableId": "TES-3", "title": "Set up CI pipeline", "storyPoints": 3 }
      ]
    }
  }
}
```

## Errors

| Case | `extensions.code` | Message |
| ---- | ----------------- | ------- |
| The sprint doesn't exist, its board or project was deleted, or the user isn't a member of its project | `NOT_FOUND` | Sprint '…' was not found. |
| The user is a `READER` | `AUTH_NOT_AUTHORIZED` | Only writers and owners of the project can change the tasks of a sprint. |
| The sprint is closed | `BAD_USER_INPUT` | Sprint 'Sprint 3' is closed, so its tasks can't change. |
| A task doesn't exist, was deleted, is on a deleted board, or is in a project the user isn't a member of | `NOT_FOUND` | Task '…' was not found. |
| A task is on another board (of this or another project the user is a member of) | `BAD_USER_INPUT` | TES-7 is on another board. A sprint can only have tasks of its own board. |
| A task is in another open sprint | `BAD_USER_INPUT` | TES-4 is already in sprint 'Sprint 2'. Remove it from that sprint first. |
| `taskIds` is empty | `BAD_USER_INPUT` | Choose at least one task. |
| More than 100 task ids | `BAD_USER_INPUT` | You can add or remove at most 100 tasks at once. |
| A field is missing, or an id isn't a UUID | (none) | Refused by the schema |
| No token, or an expired or invalid token | `AUTH_NOT_AUTHENTICATED` | The current user is not authorized to access this resource. |

When several things are wrong, the first one is reported, in this order: the number of ids, the sprint (found, role, open), whether every task can be found, then the rules for each task in the order the ids were sent.

## Notes

- A task's `sprintId` (in [`Task`](../types.md#task)) says which sprint it is in, so the board and the backlog can show it.
- Close the sprint with [`closeSprint`](closeSprint.md): its unfinished tasks go back to the backlog, ready for the next sprint.
