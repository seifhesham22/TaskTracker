# addTasksToSprint

Puts tasks from the backlog into a planned or active sprint. This is sprint planning: the user drags tasks from the backlog into the sprint and they become its plan.

The response is the [`Sprint`](../types.md#sprint) with its `tasks` and `totalStoryPoints`, so the app can show the plan and its total straight away.

**Needs a token**: send `Authorization: Bearer <accessToken>` (see [Authentication](../README.md#authentication)).

**Writers and the owner**: the user in the token must be a `WRITER` or the `OWNER` of the sprint's project. A `READER` gets `AUTH_NOT_AUTHORIZED`. For anyone who isn't a member, the sprint doesn't seem to exist (`NOT_FOUND`). See [Project access](../README.md#project-access). Creating, starting, closing and deleting a sprint stays with the owner.

[Back to the API index](../README.md)

## Planning a sprint

A sprint belongs to one board. Putting a task into a sprint doesn't move it: the task stays on its board, in its column. It only gets the sprint's id in `sprintId`.

### A sprint's life

```
createSprint ──► PLANNED ──startSprint──► ACTIVE ──closeSprint──► CLOSED
                    │                        │
                    └──────deleteSprint──────┴──► gone, its tasks back in the backlog
```

| Status    | Tasks can be added and removed | Owner can |
| --------- | ------------------------------ | --------- |
| `PLANNED` | Yes | [`startSprint`](startSprint.md), [`deleteSprint`](deleteSprint.md) |
| `ACTIVE`  | Yes | [`closeSprint`](closeSprint.md), [`deleteSprint`](deleteSprint.md) |
| `CLOSED`  | No  | Nothing: it is history |

A board has at most one `ACTIVE` sprint, and any number of `PLANNED` ones.

### The backlog screen: planning

Planning happens here, not on the board.

1. The owner creates a sprint on the board with [`createSprint`](createSprint.md): a name and its days (for example 14 for two weeks). It is `PLANNED`.
2. The screen shows the board's sprints with `sprints` in [`board`](../queries/board.md), each with its `tasks` and `totalStoryPoints`; any member can read them.
3. Below them, the tasks that aren't in any sprint come from [`backlog`](../queries/backlog.md) with `where: { boardId: { eq: "<board id>" }, sprintId: { eq: null } }`, in backlog order, in pages.
4. Tasks get their story points with [`updateTask`](updateTask.md) (`storyPoints`).
5. Dragging tasks from the backlog into a sprint calls `addTasksToSprint` with their ids. Dragging a task back out calls [`removeTasksFromSprint`](removeTasksFromSprint.md). Reordering the backlog is [`rankTask`](rankTask.md).
6. When the plan is ready, the owner presses "Start sprint": [`startSprint`](startSprint.md). The sprint becomes `ACTIVE`, from today for its days.

### The board screen: the active sprint

1. The board's active sprint is the one with `status: ACTIVE` in `sprints` in [`board`](../queries/board.md).
2. Its tasks, in their columns, come from [`tasks`](../queries/tasks.md) with `where: { sprintId: { eq: "<active sprint id>" } }`. With no active sprint, the board shows that no sprint is running.
3. Moving a task between columns is [`moveTask`](moveTask.md), as before.
4. At the end, the owner presses "Close sprint": [`closeSprint`](closeSprint.md). Done tasks stay with the sprint, the others go back to the backlog for the next sprint.

## Rules

- **Same board.** Every task must be on the sprint's board. Any task can be added, subtasks included: every task is a normal task.
- **One sprint at a time.** A task that is already in another planned or active sprint is refused: remove it from that sprint first. A finished task that stayed in a closed sprint can be added to a new sprint; the closed sprint's `finishedTasks` keep showing it.
- **Planned and active sprints only.** Tasks can be added before and after the sprint starts. The tasks of a closed sprint can't change.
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
| `sprintId` | `UUID!`     | yes      | A planned or active sprint |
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
| The project is archived (see [Archived projects](../README.md#archived-projects)) | `PROJECT_ARCHIVED` | Project '…' is archived, so it can't change. The owner can restore it to make changes again. |
| The sprint is closed | `BAD_USER_INPUT` | Sprint 'Sprint 3' is closed, so its tasks can't change. |
| A task doesn't exist, was deleted, is on a deleted board, or is in a project the user isn't a member of | `NOT_FOUND` | Task '…' was not found. |
| A task is on another board (of this or another project the user is a member of) | `BAD_USER_INPUT` | TES-7 is on another board. A sprint can only have tasks of its own board. |
| A task is in another planned or active sprint | `BAD_USER_INPUT` | TES-4 is already in sprint 'Sprint 2'. Remove it from that sprint first. |
| `taskIds` is empty | `BAD_USER_INPUT` | Choose at least one task. |
| More than 100 task ids | `BAD_USER_INPUT` | You can add or remove at most 100 tasks at once. |
| A field is missing, or an id isn't a UUID | (none) | Refused by the schema |
| No token, or an expired or invalid token | `AUTH_NOT_AUTHENTICATED` | The current user is not authorized to access this resource. |

When several things are wrong, the first one is reported, in this order: the number of ids, the sprint (found, role, not closed), whether every task can be found, then the rules for each task in the order the ids were sent.

## Notes

- A task's `sprintId` (in [`Task`](../types.md#task)) says which sprint it is in, so the board and the backlog can show it.
- Close the sprint with [`closeSprint`](closeSprint.md): its unfinished tasks go back to the backlog, ready for the next sprint.
