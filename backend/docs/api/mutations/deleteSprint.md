# deleteSprint

Deletes a planned or active sprint. Its tasks aren't deleted: they all go back to the backlog (their `sprintId` becomes `null`), and nothing else about them changes.

The response says which sprint was deleted and lists the tasks that went back to the backlog, so the app can update both screens without loading them again.

**Needs a token**: send `Authorization: Bearer <accessToken>` (see [Authentication](../README.md#authentication)).

**Owner only**: the user in the token must be the `OWNER` of the sprint's project. A `WRITER` or `READER` gets `AUTH_NOT_AUTHORIZED`. For anyone who isn't a member, the sprint doesn't seem to exist (`NOT_FOUND`). See [Project access](../README.md#project-access).

**Ask the owner to confirm first.** Deleting can't be undone, so the apps show a confirmation, for example "Delete Sprint 3? Its 5 tasks go back to the backlog", and call `deleteSprint` only after the owner confirms.

How a sprint goes from planned to closed is in [A sprint's life](addTasksToSprint.md#a-sprints-life).

[Back to the API index](../README.md)

## What deleting does

- **The sprint is gone**: it is no longer in the board's or the project's `sprints`, and its id gives `NOT_FOUND`.
- **Every task in it goes back to the backlog**, whatever its status: done tasks too. Its status, column, place in the backlog, assignees, dates and story points don't change.
- **All or nothing.** The tasks and the sprint are saved together. If anything fails, nothing is saved and the sprint keeps its tasks.
- Deleting the active sprint frees the board: another sprint can then start.
- A task added to the sprint while it is being deleted goes back to the backlog too.

## Rules

- **Planned and active sprints only.** A closed sprint can't be deleted: it keeps its saved result (`finishedTasks`, `unfinishedTasks`).

## Input

| Field      | Type    | Required | Notes |
| ---------- | ------- | -------- | ----- |
| `sprintId` | `UUID!` | yes      | A planned or active sprint |

## Returns

A [`DeleteSprintPayload`](../types.md#deletesprintpayload).

## Example

```graphql
mutation {
  deleteSprint(input: { sprintId: "01a24a10-6c2e-7d41-9b8f-3e5a7c9d1f20" }) {
    deletedSprintId
    tasksMovedToBacklog {
      readableId
      title
      sprintId
    }
  }
}
```

## Response

```json
{
  "data": {
    "deleteSprint": {
      "deletedSprintId": "01a24a10-6c2e-7d41-9b8f-3e5a7c9d1f20",
      "tasksMovedToBacklog": [
        { "readableId": "TES-2", "title": "Build login page", "sprintId": null },
        { "readableId": "TES-3", "title": "Set up CI pipeline", "sprintId": null }
      ]
    }
  }
}
```

## Errors

| Case | `extensions.code` | Message |
| ---- | ----------------- | ------- |
| The sprint doesn't exist (or was already deleted), its board or project was deleted, or the user isn't a member of its project | `NOT_FOUND` | Sprint '…' was not found. |
| The user is a `WRITER` or `READER` | `AUTH_NOT_AUTHORIZED` | Only the owner of the project can delete sprints. |
| The project is archived (see [Archived projects](../README.md#archived-projects)) | `PROJECT_ARCHIVED` | Project '…' is archived, so it can't change. The owner can restore it to make changes again. |
| The sprint is closed | `BAD_USER_INPUT` | Sprint 'Sprint 3' is closed, so it can't be deleted. A closed sprint keeps its results. |
| `sprintId` is missing | (none) | Refused by the schema: the field is required |
| No token, or an expired or invalid token | `AUTH_NOT_AUTHENTICATED` | The current user is not authorized to access this resource. |

## Notes

- Two requests deleting the same sprint at the same moment delete it once: the other gets `NOT_FOUND`.
- To take only some tasks out of a sprint, use [`removeTasksFromSprint`](removeTasksFromSprint.md) instead.
