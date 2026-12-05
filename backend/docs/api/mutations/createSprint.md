# createSprint

Adds a sprint to a board: a name and how many days it lasts (7 for one week, 14 for two weeks, and so on). A new sprint is `PLANNED` and has no dates yet. It gets them when the owner starts it with [`startSprint`](startSprint.md): it starts that day and ends after its days. A sprint belongs to one board, and only that board's tasks can be planned into it.

The new sprint appears in the board's `sprints` (in [`board`](../queries/board.md), and in `boards` in [`projects`](../queries/projects.md)), and in the project's `sprints`, for every member.

The response is the saved [`Sprint`](../types.md#sprint).

**Needs a token**: send `Authorization: Bearer <accessToken>` (see [Authentication](../README.md#authentication)).

**Owner only**: the user in the token must be the `OWNER` of the board's project. A `WRITER` or `READER` gets `AUTH_NOT_AUTHORIZED`. For anyone who isn't a member, the board doesn't seem to exist (`NOT_FOUND`). See [Project access](../README.md#project-access).

The apps can show the "Create sprint" button only when the project's `role` is `OWNER` (from [`projects`](../queries/projects.md)). The API refuses everyone else anyway.

How a sprint goes from planned to closed is in [A sprint's life](addTasksToSprint.md#a-sprints-life).

[Back to the API index](../README.md)

## Rules

- **The name** is required. Spaces around it are removed, and it has 1 to 100 characters. No two sprints of a board have the same name, in any case (`Sprint 3` and `sprint 3` are the same), and that includes closed sprints. Two boards can each have a `Sprint 1`.
- **The length** is a whole number of days from 1 to 30. The app can offer "1 week", "2 weeks", "3 weeks", "4 weeks" and send 7, 14, 21 or 28.
- **No dates yet.** `startDate` and `endDate` are `null` until the sprint is started.
- A board can have several planned sprints, also while one of its sprints is active: the next sprint can be planned before the current one ends.
- A refused request saves nothing.

## Input

| Field          | Type      | Required | Notes |
| -------------- | --------- | -------- | ----- |
| `boardId`      | `UUID!`   | yes      | The board the sprint belongs to |
| `name`         | `String!` | yes      | 1 to 100 characters, unique on the board in any case |
| `durationDays` | `Int!`    | yes      | How many days the sprint lasts, 1 to 30 |

## Returns

The new [`Sprint`](../types.md#sprint), with `status: PLANNED`.

## Example

```graphql
mutation {
  createSprint(
    input: {
      boardId: "01a18766-48b5-7fb8-a04c-13e1bf648def"
      name: "Sprint 3"
      durationDays: 14
    }
  ) {
    id
    boardId
    name
    durationDays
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
      "durationDays": 14,
      "startDate": null,
      "endDate": null,
      "status": "PLANNED"
    }
  }
}
```

## Errors

| Case | `extensions.code` | Message |
| ---- | ----------------- | ------- |
| The board doesn't exist, was deleted, its project was deleted, or the user isn't a member | `NOT_FOUND` | Board '…' was not found. |
| The user is a `WRITER` or `READER` | `AUTH_NOT_AUTHORIZED` | Only the owner of the project can create sprints. |
| The project is archived (see [Archived projects](../README.md#archived-projects)) | `PROJECT_ARCHIVED` | Project '…' is archived, so it can't change. The owner can restore it to make changes again. |
| The name is empty or only spaces | `BAD_USER_INPUT` | Sprint name cannot be empty or only spaces. |
| The name is longer than 100 characters | `BAD_USER_INPUT` | Sprint name cannot be longer than 100 characters. |
| The board already has a sprint with that name | `BAD_USER_INPUT` | A sprint named 'Sprint 3' already exists on this board. |
| `durationDays` is under 1 or over 30 | `BAD_USER_INPUT` | A sprint must last from 1 to 30 days. |
| A field is missing, or `durationDays` isn't a whole number | (none) | Refused by the schema |
| No token, or an expired or invalid token | `AUTH_NOT_AUTHENTICATED` | The current user is not authorized to access this resource. |

## Notes

- Two requests with the same name on the same board at the same moment can't both succeed: one creates the sprint, the other gets the name error.
- Plan the sprint with [`addTasksToSprint`](addTasksToSprint.md), start it with [`startSprint`](startSprint.md), and close it with [`closeSprint`](closeSprint.md). A sprint that isn't needed any more is removed with [`deleteSprint`](deleteSprint.md).
