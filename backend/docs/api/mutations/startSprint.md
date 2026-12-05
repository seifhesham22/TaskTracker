# startSprint

Starts a planned sprint: the "Start sprint" button. The sprint becomes `ACTIVE` and gets its dates: it starts today and ends after its `durationDays`. Its tasks don't change.

The response is the started [`Sprint`](../types.md#sprint), with `status: ACTIVE`, `startDate` and `endDate`.

**Needs a token**: send `Authorization: Bearer <accessToken>` (see [Authentication](../README.md#authentication)).

**Owner only**: the user in the token must be the `OWNER` of the sprint's project. A `WRITER` or `READER` gets `AUTH_NOT_AUTHORIZED`. For anyone who isn't a member, the sprint doesn't seem to exist (`NOT_FOUND`). See [Project access](../README.md#project-access).

How a sprint goes from planned to closed is in [A sprint's life](addTasksToSprint.md#a-sprints-life).

[Back to the API index](../README.md)

## The dates

- `startDate` is today, the day the sprint is started. It is the date in UTC, at midnight UTC, like every day in the API (see [Task dates](../task-dates.md)). In a time zone ahead of UTC, a sprint started just after midnight gets the day before.
- `endDate` is `startDate` plus `durationDays`, counting both days: a 14-day sprint started on December 7 ends on December 20. A 1-day sprint ends the day it starts.
- The dates are set once. Starting doesn't happen again, and closing doesn't change them.

## Rules

- **Only a planned sprint can start.** A sprint that is already active, or closed, is refused.
- **One active sprint per board.** While a board has an active sprint, no other sprint of that board can start: close the active one first (or delete it). Sprints of other boards don't matter.
- A sprint with no tasks can start; tasks can still be added and removed while it is active.
- Two requests starting two sprints of the same board at the same moment can't both succeed: one starts, the other gets the "already active" error.
- A refused request changes nothing.

## Input

| Field      | Type    | Required | Notes |
| ---------- | ------- | -------- | ----- |
| `sprintId` | `UUID!` | yes      | A planned sprint |

## Returns

The started [`Sprint`](../types.md#sprint).

## Example

```graphql
mutation {
  startSprint(input: { sprintId: "01a24a10-6c2e-7d41-9b8f-3e5a7c9d1f20" }) {
    id
    name
    status
    durationDays
    startDate
    endDate
  }
}
```

## Response

```json
{
  "data": {
    "startSprint": {
      "id": "01a24a10-6c2e-7d41-9b8f-3e5a7c9d1f20",
      "name": "Sprint 3",
      "status": "ACTIVE",
      "durationDays": 14,
      "startDate": "2026-12-07T00:00:00Z",
      "endDate": "2026-12-20T00:00:00Z"
    }
  }
}
```

## Errors

| Case | `extensions.code` | Message |
| ---- | ----------------- | ------- |
| The sprint doesn't exist, its board or project was deleted, or the user isn't a member of its project | `NOT_FOUND` | Sprint '…' was not found. |
| The user is a `WRITER` or `READER` | `AUTH_NOT_AUTHORIZED` | Only the owner of the project can start sprints. |
| The project is archived (see [Archived projects](../README.md#archived-projects)) | `PROJECT_ARCHIVED` | Project '…' is archived, so it can't change. The owner can restore it to make changes again. |
| The sprint is already active | `BAD_USER_INPUT` | Sprint 'Sprint 3' has already started. |
| The sprint is closed | `BAD_USER_INPUT` | Sprint 'Sprint 3' is closed, so it can't start again. |
| Another sprint of the board is active | `BAD_USER_INPUT` | Sprint 'Sprint 2' is already active on this board. Close it before you start another one. |
| `sprintId` is missing | (none) | Refused by the schema: the field is required |
| No token, or an expired or invalid token | `AUTH_NOT_AUTHENTICATED` | The current user is not authorized to access this resource. |

## Notes

- The apps can show the "Start sprint" button on a `PLANNED` sprint when the project's `role` is `OWNER`, and disable it while the board has an `ACTIVE` sprint (from `sprints` in [`board`](../queries/board.md)).
- After starting, the board screen shows the sprint's tasks with [`tasks`](../queries/tasks.md) and `where: { sprintId: { eq: "<sprint id>" } }`.
