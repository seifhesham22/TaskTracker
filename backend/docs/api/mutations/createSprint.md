# createSprint

Adds a sprint to a board: a name and a period from a start day to an end day. A new sprint is `OPEN`. A sprint belongs to one board, and only that board's tasks can be planned into it.

The new sprint appears in the board's `sprints` (in [`board`](../queries/board.md), and in `boards` in [`projects`](../queries/projects.md)), and in the project's `sprints`, for every member.

The response is the saved [`Sprint`](../types.md#sprint).

**Needs a token**: send `Authorization: Bearer <accessToken>` (see [Authentication](../README.md#authentication)).

**Owner only**: the user in the token must be the `OWNER` of the board's project. A `WRITER` or `READER` gets `AUTH_NOT_AUTHORIZED`. For anyone who isn't a member, the board doesn't seem to exist (`NOT_FOUND`). See [Project access](../README.md#project-access).

The apps can show the "Create sprint" button only when the project's `role` is `OWNER` (from [`projects`](../queries/projects.md)). The API refuses everyone else anyway.

[Back to the API index](../README.md)

## Rules

- **The name** is required. Spaces around it are removed, and it has 1 to 100 characters. No two sprints of a board have the same name, in any case (`Sprint 3` and `sprint 3` are the same), and that includes closed sprints. Two boards can each have a `Sprint 1`.
- **The dates are days**, exactly like a task's dates: they are saved and returned as midnight UTC, and the day is the same for every user in every time zone. See [Task dates](../task-dates.md).
- **The end day can't be before the start day.** The same day is fine: that sprint lasts one day. Both days count, so a sprint from December 7 to December 20 lasts 14 days.
- Sprints of a board may overlap; the API doesn't refuse it.
- A refused request saves nothing.

Whether an open sprint is upcoming, running or past its end is for the app to show from the dates and the user's own today, the same way as [overdue tasks](../task-dates.md#today-and-overdue).

## Input

| Field       | Type        | Required | Notes |
| ----------- | ----------- | -------- | ----- |
| `boardId`   | `UUID!`     | yes      | The board the sprint belongs to |
| `name`      | `String!`   | yes      | 1 to 100 characters, unique on the board in any case |
| `startDate` | `DateTime!` | yes      | A day, e.g. `2026-12-07T00:00:00Z` |
| `endDate`   | `DateTime!` | yes      | A day, not before `startDate` |

## Returns

The new [`Sprint`](../types.md#sprint), with `status: OPEN`.

## Example

```graphql
mutation {
  createSprint(
    input: {
      boardId: "01a18766-48b5-7fb8-a04c-13e1bf648def"
      name: "Sprint 3"
      startDate: "2026-12-07T00:00:00Z"
      endDate: "2026-12-20T00:00:00Z"
    }
  ) {
    id
    boardId
    name
    startDate
    endDate
    status
  }
}
```

## Response

```json
{
  "data": {
    "createSprint": {
      "id": "01a24a10-6c2e-7d41-9b8f-3e5a7c9d1f20",
      "boardId": "01a18766-48b5-7fb8-a04c-13e1bf648def",
      "name": "Sprint 3",
      "startDate": "2026-12-07T00:00:00Z",
      "endDate": "2026-12-20T00:00:00Z",
      "status": "OPEN"
    }
  }
}
```

## Errors

| Case | `extensions.code` | Message |
| ---- | ----------------- | ------- |
| The board doesn't exist, was deleted, its project was deleted, or the user isn't a member | `NOT_FOUND` | Board '…' was not found. |
| The user is a `WRITER` or `READER` | `AUTH_NOT_AUTHORIZED` | Only the owner of the project can create sprints. |
| The name is empty or only spaces | `BAD_USER_INPUT` | Sprint name cannot be empty or only spaces. |
| The name is longer than 100 characters | `BAD_USER_INPUT` | Sprint name cannot be longer than 100 characters. |
| The board already has a sprint with that name | `BAD_USER_INPUT` | A sprint named 'Sprint 3' already exists on this board. |
| The end day is before the start day | `BAD_USER_INPUT` | The end date cannot be before the start date. |
| A field is missing, or a date isn't a valid date | (none) | Refused by the schema |
| No token, or an expired or invalid token | `AUTH_NOT_AUTHENTICATED` | The current user is not authorized to access this resource. |

## Notes

- Two requests with the same name on the same board at the same moment can't both succeed: one creates the sprint, the other gets the name error.
- Plan the sprint with [`addTasksToSprint`](addTasksToSprint.md), and close it with [`closeSprint`](closeSprint.md).
