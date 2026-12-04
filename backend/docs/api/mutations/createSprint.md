# createSprint

Adds a sprint to a project: a name and a period from a start day to an end day. A new sprint is `OPEN`. It then appears in the project's `sprints` in [`projects`](../queries/projects.md), for every member.

The response is the saved [`Sprint`](../types.md#sprint).

**Needs a token**: send `Authorization: Bearer <accessToken>` (see [Authentication](../README.md#authentication)).

**Owner only**: the user in the token must be the `OWNER` of the project. A `WRITER` or `READER` gets `AUTH_NOT_AUTHORIZED`. For anyone who isn't a member, the project doesn't seem to exist (`NOT_FOUND`). See [Project access](../README.md#project-access).

The apps can show the "Create sprint" button only when the project's `role` is `OWNER` (from [`projects`](../queries/projects.md)). The API refuses everyone else anyway.

[Back to the API index](../README.md)

## Rules

- **The name** is required. Spaces around it are removed, and it has 1 to 100 characters. No two sprints of a project have the same name, in any case (`Sprint 3` and `sprint 3` are the same), and that includes closed sprints.
- **The dates are days**, exactly like a task's dates: they are saved and returned as midnight UTC, and the day is the same for every user in every time zone. See [Task dates](../task-dates.md).
- **The end day can't be before the start day.** The same day is fine: that sprint lasts one day. Both days count, so a sprint from December 7 to December 20 lasts 14 days.
- Sprints of a project may overlap; the API doesn't refuse it.
- A refused request saves nothing.

Whether an open sprint is upcoming, running or past its end is for the app to show from the dates and the user's own today, the same way as [overdue tasks](../task-dates.md#today-and-overdue).

## Input

| Field       | Type        | Required | Notes |
| ----------- | ----------- | -------- | ----- |
| `projectId` | `UUID!`     | yes      | |
| `name`      | `String!`   | yes      | 1 to 100 characters, unique in the project in any case |
| `startDate` | `DateTime!` | yes      | A day, e.g. `2026-12-07T00:00:00Z` |
| `endDate`   | `DateTime!` | yes      | A day, not before `startDate` |

## Returns

The new [`Sprint`](../types.md#sprint), with `status: OPEN`.

## Example

```graphql
mutation {
  createSprint(
    input: {
      projectId: "01a182a9-9195-783d-baa3-8ffde80a5072"
      name: "Sprint 3"
      startDate: "2026-12-07T00:00:00Z"
      endDate: "2026-12-20T00:00:00Z"
    }
  ) {
    id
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
| The project doesn't exist, was deleted, or the user isn't a member | `NOT_FOUND` | Project '…' was not found. |
| The user is a `WRITER` or `READER` | `AUTH_NOT_AUTHORIZED` | Only the owner of the project can create sprints. |
| The name is empty or only spaces | `BAD_USER_INPUT` | Sprint name cannot be empty or only spaces. |
| The name is longer than 100 characters | `BAD_USER_INPUT` | Sprint name cannot be longer than 100 characters. |
| The project already has a sprint with that name | `BAD_USER_INPUT` | A sprint named 'Sprint 3' already exists in this project. |
| The end day is before the start day | `BAD_USER_INPUT` | The end date cannot be before the start date. |
| A field is missing, or a date isn't a valid date | (none) | Refused by the schema |
| No token, or an expired or invalid token | `AUTH_NOT_AUTHENTICATED` | The current user is not authorized to access this resource. |

## Notes

- Two requests with the same name at the same moment can't both succeed: one creates the sprint, the other gets the name error.
- Tasks are added to a sprint by a later feature; until then, every task's `sprintId` is `null`. Close a sprint with [`closeSprint`](closeSprint.md).
