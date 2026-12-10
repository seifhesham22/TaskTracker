# closeSprint

Ends the active sprint and saves what was finished in it and what wasn't. No task is deleted. Only an `ACTIVE` sprint can be closed: a planned sprint is started with [`startSprint`](startSprint.md) first, or removed with [`deleteSprint`](deleteSprint.md).

The response is the closed [`Sprint`](../types.md#sprint), with `status: CLOSED`, `closedAt`, `finishedTasks` and `unfinishedTasks`.

**Needs a token**: send `Authorization: Bearer <accessToken>` (see [Authentication](../README.md#authentication)).

**Owner only**: the user in the token must be the `OWNER` of the sprint's project. A `WRITER` or `READER` gets `AUTH_NOT_AUTHORIZED`. For anyone who isn't a member, the sprint doesn't seem to exist (`NOT_FOUND`). See [Project access](../README.md#project-access).

How a sprint goes from planned to closed is in [A sprint's life](addTasksToSprint.md#a-sprints-life).

**Ask the owner to confirm first.** Closing can't be undone, so the apps show a confirmation, for example "Close Sprint 3? 4 tasks are finished, 2 unfinished tasks go back to the backlog", and call `closeSprint` only after the owner confirms.

[Back to the API index](../README.md)

## What closing does

The tasks in the sprint are the tasks whose `sprintId` is the sprint's `id`: the sprint's `tasks`, put there with [`addTasksToSprint`](addTasksToSprint.md).

| A task in the sprint that is… | Counts as | After closing |
| ----------------------------- | --------- | ------------- |
| In a column of category `DONE` | **finished** | It stays in the sprint: its `sprintId` doesn't change |
| In any other column (`BACKLOG`, `TO_DO`, `IN_PROGRESS`, `CANCELLED`) | **unfinished** | It leaves the sprint: its `sprintId` becomes `null`, so it is back in the backlog, ready for a later sprint |

- **Nothing else about a task changes**: not its status or column, its place in the backlog, its assignees, dates, subtasks or dependencies. An unfinished task in progress is still `IN_PROGRESS` after closing.
- **The result is saved.** `finishedTasks` and `unfinishedTasks` keep showing what the sprint finished and didn't, even when those tasks change later (for example when an unfinished task is done in the next sprint).
- **All or nothing.** The sprint's status, the saved result and the tasks that leave the sprint are saved together. If anything fails, nothing is saved and the sprint stays active.
- The sprint's `closedAt` is the moment it was closed. The sprint can be closed on any day, also before or after its `endDate`. Its `startDate` and `endDate` don't change.
- Once it is closed, the board has no active sprint, so the next planned sprint can be started.
- A sprint with no tasks can be closed; both lists are then empty.
- A deleted subtask isn't counted.

## Rules

- **Only an active sprint can be closed.** A planned sprint is refused: start it or delete it.
- A closed sprint **can't be closed again**, can't start again, and can't be deleted.
- Tasks that change while the sprint is being closed are counted as they are when it is saved: a task moved to Done at that moment counts as finished.

## Input

| Field      | Type    | Required | Notes |
| ---------- | ------- | -------- | ----- |
| `sprintId` | `UUID!` | yes      | An active sprint |

## Returns

The closed [`Sprint`](../types.md#sprint).

## Example

```graphql
mutation {
  closeSprint(input: { sprintId: "01a24a10-6c2e-7d41-9b8f-3e5a7c9d1f20" }) {
    id
    name
    status
    closedAt
    finishedTasks {
      readableId
      title
      status
    }
    unfinishedTasks {
      readableId
      title
      status
      sprintId
    }
  }
}
```

## Response

```json
{
  "data": {
    "closeSprint": {
      "id": "01a24a10-6c2e-7d41-9b8f-3e5a7c9d1f20",
      "name": "Sprint 3",
      "status": "CLOSED",
      "closedAt": "2026-12-20T16:42:10.512Z",
      "finishedTasks": [
        { "readableId": "TES-2", "title": "Build login page", "status": "DONE" }
      ],
      "unfinishedTasks": [
        { "readableId": "TES-3", "title": "Set up CI pipeline", "status": "IN_PROGRESS", "sprintId": null }
      ]
    }
  }
}
```

## Errors

| Case | `extensions.code` | Message |
| ---- | ----------------- | ------- |
| The sprint doesn't exist, its board or project was deleted, or the user isn't a member of its project | `NOT_FOUND` | Sprint '…' was not found. |
| The user is a `WRITER` or `READER` | `AUTH_NOT_AUTHORIZED` | Only the owner of the project can close sprints. |
| The project is archived (see [Archived projects](../README.md#archived-projects)) | `PROJECT_ARCHIVED` | Project '…' is archived, so it can't change. The owner can restore it to make changes again. |
| The sprint is planned (not started) | `BAD_USER_INPUT` | Sprint 'Sprint 3' hasn't started yet, so it can't be closed. Start it or delete it. |
| The sprint is already closed | `BAD_USER_INPUT` | Sprint 'Sprint 3' is already closed. |
| `sprintId` is missing | (none) | Refused by the schema: the field is required |
| No token, or an expired or invalid token | `AUTH_NOT_AUTHENTICATED` | The current user is not authorized to access this resource. |

## Notes

- Read closed sprints later with `sprints` in [`projects`](../queries/projects.md); the lists are the same as in this response.
- Two requests closing the same sprint at the same moment close it once: the other gets "already closed".
