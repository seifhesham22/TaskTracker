# taskHistory

Returns the history of one task: every change made to it, newest first, one page at a time. Each entry says who made the change (`actor`), when (`createdAt`) and what changed (`changes`): which field, the value before and the value after, or which member was assigned or unassigned.

**Needs a token**: send `Authorization: Bearer <accessToken>` (see [Authentication](../README.md#authentication)).

**Members only**: the user in the token must be a member of the task's project, with any role (`READER`, `WRITER` or `OWNER`). For anyone else, including someone who was removed from the project, the task doesn't seem to exist: they get the same `NOT_FOUND` as for an unknown id. See [Project access](../README.md#project-access).

**Can't be changed, kept for 90 days**: nobody can edit or delete history, not even the owner of the project. Entries older than 90 days are deleted automatically. See [Can't be changed](#cant-be-changed) and [Kept for 90 days](#kept-for-90-days).

[Back to the API index](../README.md)

## Arguments

| Argument   | Type    | Required | Notes |
| ---------- | ------- | -------- | ----- |
| `taskId`   | `UUID!` | yes      | Any task, subtasks included |
| `page`     | `Int!`  | no, default `1` | 1 or more |
| `pageSize` | `Int!`  | no, default `20` | From 1 to 100 |

## What is recorded

| Change | Made with | `field` | `oldValue` and `newValue` |
| ------ | --------- | ------- | ------------------------- |
| Title | [`updateTask`](../mutations/updateTask.md) | `TITLE` | The title before and after |
| Description | [`updateTask`](../mutations/updateTask.md) | `DESCRIPTION` | The whole text before and after |
| Priority | [`updateTask`](../mutations/updateTask.md) | `PRIORITY` | `LOW`, `MEDIUM`, `HIGH` or `CRITICAL` |
| Status | [`moveTask`](../mutations/moveTask.md) | `STATUS` | The status of the column before and after: `BACKLOG`, `TO_DO`, `IN_PROGRESS`, `DONE` or `CANCELLED` |
| Start date | [`updateTask`](../mutations/updateTask.md) | `START_DATE` | The day, like `2026-12-05` |
| Due date | [`updateTask`](../mutations/updateTask.md) | `DUE_DATE` | The day, like `2026-12-09` |
| Story points | [`updateTask`](../mutations/updateTask.md) | `STORY_POINTS` | The number as text, like `5` |
| A member was assigned | [`assignTask`](../mutations/assignTask.md) | `ASSIGNEE_ADDED` | Both `null`. `assignee` is the member |
| A member was unassigned | [`unassignTask`](../mutations/unassignTask.md) | `ASSIGNEE_REMOVED` | Both `null`. `assignee` is the member |

- **One entry for each saved change.** An `updateTask` that changes three fields is one entry with three items in `changes`, in the order of the table above. Each `moveTask`, `assignTask` and `unassignTask` is one entry with one item.
- **Only real changes.** Nothing is recorded for a value sent again (the same title, the same day with another time, a move to the same column), for a member who was already assigned or wasn't assigned, or for a change refused with an error.
- **`null` means "not set".** For example `oldValue: null` on `DUE_DATE` is a due date set for the first time, and `newValue: null` a due date that was cleared. Show it as "None" or "Not set".
- **Values are text, ready to show.** The status and priority values are the same as `Task.status` and `Task.priority`. A day is only a day, `yyyy-MM-dd`, without a time or time zone: it is the day the task shows.
- A task can have several assignees, so assigning and unassigning are recorded one member at a time, not as a list before and after.

## Not recorded

- **Creating the task.** The history starts with the first change after it. The values a task was created with, its first assignee included, aren't entries.
- **A move to another column with the same status**, for example from "In progress" to "In review" when both are `IN_PROGRESS`. The status didn't change.
- **Everything else about a task**: comments (see [`taskComments`](taskComments.md)), the place in the backlog ([`rankTask`](../mutations/rankTask.md)), sprints, dependencies, and deleting a subtask.

## Who made it

- `actor` is the user whose token made the change. It still shows after they leave the project.
- `actor` is `null` when that account was deleted. It will also be `null` for changes the server makes by itself, but there are none yet.
- `assignee` is `null` when that account was deleted.

## Can't be changed

- There is no mutation to edit or delete history. That is the same for every role, the owner included.
- The database refuses any change or deletion of an entry, also from tools connected straight to it.
- An entry is saved together with the change it describes: either both are saved or neither is. A change that fails leaves no entry.
- The history of a deleted subtask is kept for the same 90 days, but it can't be read any more: the subtask answers `NOT_FOUND`.

## Kept for 90 days

- Every night at 03:00 UTC, the server deletes the entries saved more than 90 days before, with all their changes.
- An entry is deleted whole, never one change of it.
- The entries of the last 90 days can't be deleted, not even by that cleanup: the database refuses it.
- After the cleanup, `totalCount` counts only the entries that are left. A task whose last change is older than 90 days shows an empty history.

## Order

Newest first: by `createdAt`, then by `id` for entries saved at the same moment. The order is the same for every member and every request.

- **A new entry always goes on top**, on page 1. It pushes the others one place down, so the next page can start with one that is already on the screen. Skip the ids you already show, or load again from page 1.
- The list doesn't update by itself. To see new changes, ask for page 1 again.
- Two changes of the same task at the same moment are saved one after the other, so the `oldValue` of the later one is the `newValue` of the earlier one.

## One moment

Each answer is read at one moment. `totalCount` and `items` always agree, even when a change is saved while the request runs. That change shows in the next request.

## Returns

A [`TaskHistoryPage`](../types.md#taskhistorypage).

## Example

```graphql
query {
  taskHistory(taskId: "01a1ff0a-2a9f-797d-afa7-03fdc03b0dbc", page: 1, pageSize: 20) {
    totalCount
    totalPages
    hasNextPage
    items {
      id
      createdAt
      actor {
        id
        email
      }
      changes {
        field
        oldValue
        newValue
        assignee {
          id
          email
        }
      }
    }
  }
}
```

## Response

The newest entry: admin assigned user1. Before it, admin moved the task from `TO_DO` to `IN_PROGRESS`. The oldest: user1 renamed the task and moved its due date, in one edit.

```json
{
  "data": {
    "taskHistory": {
      "totalCount": 3,
      "totalPages": 1,
      "hasNextPage": false,
      "items": [
        {
          "id": "01a2f8d2-6e1f-7a3b-9c4d-5e6f7a8b9c0d",
          "createdAt": "2026-12-05T14:03:51.778Z",
          "actor": { "id": "01a1fe30-8b72-7cdf-8965-2fc7f351b2d6", "email": "admin@local.test" },
          "changes": [
            {
              "field": "ASSIGNEE_ADDED",
              "oldValue": null,
              "newValue": null,
              "assignee": { "id": "01a1fe30-8c5d-77a5-ac97-8204a111ec11", "email": "user1@local.test" }
            }
          ]
        },
        {
          "id": "01a2f6b0-3c4d-7e5f-8a6b-7c8d9e0f1a2b",
          "createdAt": "2026-12-05T11:42:17.204Z",
          "actor": { "id": "01a1fe30-8b72-7cdf-8965-2fc7f351b2d6", "email": "admin@local.test" },
          "changes": [
            { "field": "STATUS", "oldValue": "TO_DO", "newValue": "IN_PROGRESS", "assignee": null }
          ]
        },
        {
          "id": "01a2f3c1-5b7e-7a10-9c2d-3e4f5a6b7c8d",
          "createdAt": "2026-12-05T09:14:03.512Z",
          "actor": { "id": "01a1fe30-8c5d-77a5-ac97-8204a111ec11", "email": "user1@local.test" },
          "changes": [
            { "field": "TITLE", "oldValue": "Build login page", "newValue": "Build login and signup page", "assignee": null },
            { "field": "DUE_DATE", "oldValue": "2026-12-05", "newValue": "2026-12-09", "assignee": null }
          ]
        }
      ]
    }
  }
}
```

## Errors

| Case | `extensions.code` | Message |
| ---- | ----------------- | ------- |
| The task doesn't exist, was deleted, its project was deleted, or the user isn't a member of its project | `NOT_FOUND` | Task '…' was not found. |
| `page` is 0 or less | `BAD_USER_INPUT` | Page must be 1 or more. |
| `pageSize` is under 1 or over 100 | `BAD_USER_INPUT` | Page size must be between 1 and 100. |
| `taskId` is missing | (none) | Refused by the schema: the argument is required |
| No token, or an expired or invalid token | `AUTH_NOT_AUTHENTICATED` | The current user is not authorized to access this resource. |

## Notes

- A page after the last one is not an error: `items` is empty and `totalCount` and `totalPages` still tell the real size.
- A task that was never changed returns `totalCount: 0` and `totalPages: 0`.
- Page and page size are checked before membership, so a wrong value comes back as `BAD_USER_INPUT` for anyone. That tells nothing about the task.
- Paging works the same way as in [`backlog`](backlog.md).
