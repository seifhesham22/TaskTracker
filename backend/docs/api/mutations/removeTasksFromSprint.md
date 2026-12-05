# removeTasksFromSprint

Takes tasks out of a sprint. They go back to the backlog (their `sprintId` becomes `null`), ready for this or a later sprint.

The response is the [`Sprint`](../types.md#sprint) with its `tasks` and `totalStoryPoints` after the change.

**Needs a token**: send `Authorization: Bearer <accessToken>` (see [Authentication](../README.md#authentication)).

**Writers and the owner**: the user in the token must be a `WRITER` or the `OWNER` of the sprint's project. A `READER` gets `AUTH_NOT_AUTHORIZED`. For anyone who isn't a member, the sprint doesn't seem to exist (`NOT_FOUND`). See [Project access](../README.md#project-access).

How planning works from start to end is in [`addTasksToSprint`](addTasksToSprint.md#planning-a-sprint).

[Back to the API index](../README.md)

## Rules

- **Planned and active sprints only.** The tasks of a closed sprint can't change: its finished tasks stay with it.
- **A task that isn't in this sprint is left alone**, with no error. That includes a task in another sprint: it stays there.
- **Same board.** Every task must be on the sprint's board.
- **All or nothing.** Every task is checked before anything is saved. If one task is refused, none is removed.
- From 1 to 100 task ids in one request.
- No task is deleted, and nothing else about it changes: not its status, column, place in the backlog, assignees, dates or story points.

## Input

| Field      | Type        | Required | Notes |
| ---------- | ----------- | -------- | ----- |
| `sprintId` | `UUID!`     | yes      | A planned or active sprint |
| `taskIds`  | `[UUID!]!`  | yes      | 1 to 100 ids of tasks on the sprint's board |

## Returns

The [`Sprint`](../types.md#sprint), with the `tasks` that are still in it and the new `totalStoryPoints`.

## Example

```graphql
mutation {
  removeTasksFromSprint(
    input: { sprintId: "01a24a10-6c2e-7d41-9b8f-3e5a7c9d1f20", taskIds: ["01a18766-8320-7a1b-9c3d-4e5f60718293"] }
  ) {
    id
    totalStoryPoints
    tasks {
      readableId
      storyPoints
    }
  }
}
```

## Response

```json
{
  "data": {
    "removeTasksFromSprint": {
      "id": "01a24a10-6c2e-7d41-9b8f-3e5a7c9d1f20",
      "totalStoryPoints": 5,
      "tasks": [{ "readableId": "TES-2", "storyPoints": 5 }]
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
| `taskIds` is empty | `BAD_USER_INPUT` | Choose at least one task. |
| More than 100 task ids | `BAD_USER_INPUT` | You can add or remove at most 100 tasks at once. |
| A field is missing, or an id isn't a UUID | (none) | Refused by the schema |
| No token, or an expired or invalid token | `AUTH_NOT_AUTHENTICATED` | The current user is not authorized to access this resource. |
