# notifications

Returns the inbox of the logged-in user: their own notifications, newest first, one page at a time. Each one says what happened (`type`), when (`createdAt`), who did it (`actor`) and which task it is about (`task`), with the ids the app needs to open that task. A date change also says which dates changed, from which day to which day (`dateChanges`).

**Needs a token**: send `Authorization: Bearer <accessToken>` (see [Authentication](../README.md#authentication)).

**Only your own**: the list is always the one of the user in the token. There is no argument to ask for someone else's, and nobody else can read yours.

Which changes create notifications, and for whom: see [Notifications](../notifications.md).

[Back to the API index](../README.md)

## Arguments

| Argument   | Type   | Required | Notes |
| ---------- | ------ | -------- | ----- |
| `page`     | `Int!` | no, default `1` | 1 or more |
| `pageSize` | `Int!` | no, default `20` | From 1 to 100 |

## Order

Newest first: by `createdAt`, then by `id` for notifications saved at the same moment. The order is the same for every request.

- **A new notification always goes on top**, on page 1. It pushes the others one place down, so the next page can start with one that is already on the screen. It never makes one disappear. Skip the ids you already show, or load again from page 1.
- The list doesn't update by itself. To see new notifications, ask for page 1 again.

## Access to the task

Access is checked at every request, not when the notification was saved. The notification itself always stays in the list with its `id`, `type` and `createdAt`, and counts in `totalCount`. What it shows of the project depends on what the user can open now:

| The user now | `task` | `actor` | `dateChanges` |
| ------------ | ------ | ------- | ------------- |
| Is a member of the project, and the task, its board and the project still exist | The task | Who did it | The changes |
| Is a member, but the task (a deleted subtask) or its board was deleted | `null` | Who did it | `[]` |
| Isn't a member any more, or the project was deleted | `null` | `null` | `[]` |

- Any role can open the task: `READER`, `WRITER` or `OWNER`.
- Added back to the project, the user sees the task and who did it again.
- `actor` is also `null` when the account of the user who made the change was deleted.
- `task` is the task as it is now, not as it was: a renamed task shows its new title.

## Opening the task

`task.projectId`, `task.boardId` and `task.id` are what the app needs to open the task on its board. `task.projectName` is the name to show with it.

- When `task` is `null`, show the notification without a link, for example "This task is no longer available".
- A link the app kept from an earlier answer stays safe: after the user loses access, [`board`](board.md), [`tasks`](tasks.md) and [`taskComments`](taskComments.md) answer `NOT_FOUND` for it, like for any other project they aren't in.

## Date changes

A `TASK_DATES_CHANGED` notification has one or two items in `dateChanges`, `START_DATE` first. Each has the day before the edit (`oldDate`) and after it (`newDate`). Every other type has an empty list.

- **`null` means the date wasn't set: show it as "Not set".** `oldDate: null` is a date that was set for the first time, `newDate: null` a date that was cleared.
- The days are read like a task's dates: midnight UTC, and the day is the first 10 characters. See [Reading a date](../task-dates.md#reading-a-date).
- They are the days of that edit, not the task's dates now. Later edits are notifications of their own.
- Which edits notify, and whom: see [Date changes](../notifications.md#date-changes).

## One moment

Each answer is read at one moment. `totalCount`, `items` and the access checks always agree, even when a notification is saved, a member is removed or a task is deleted while the request runs. That change shows in the next request.

## Returns

A [`NotificationPage`](../types.md#notificationpage).

## Example

```graphql
query {
  notifications(page: 1, pageSize: 20) {
    totalCount
    totalPages
    hasNextPage
    items {
      id
      type
      createdAt
      actor {
        id
        email
      }
      task {
        id
        readableId
        title
        projectId
        projectName
        boardId
      }
      dateChanges {
        field
        oldDate
        newDate
      }
    }
  }
}
```

## Response

The newest notification is a date change: the start day was set for the first time and the due day was cleared. The next one is about a blocking task. The oldest is from a project the user was removed from, so it shows no task, nobody and no changes.

```json
{
  "data": {
    "notifications": {
      "totalCount": 3,
      "totalPages": 1,
      "hasNextPage": false,
      "items": [
        {
          "id": "01a2f8d2-6e1f-7a3b-9c4d-5e6f7a8b9c0d",
          "type": "TASK_DATES_CHANGED",
          "createdAt": "2026-12-05T14:03:51.778Z",
          "actor": { "id": "01a1fe30-8b72-7cdf-8965-2fc7f351b2d6", "email": "admin@local.test" },
          "task": {
            "id": "01a1ff0a-2a9f-797d-afa7-03fdc03b0dbc",
            "readableId": "TES-2",
            "title": "Build login page",
            "projectId": "01a1fe30-8db3-7290-ae70-2491f1b53207",
            "projectName": "Test Project",
            "boardId": "01a1fe30-8db4-78f4-9027-e566a8130109"
          },
          "dateChanges": [
            { "field": "START_DATE", "oldDate": null, "newDate": "2026-12-01T00:00:00Z" },
            { "field": "DUE_DATE", "oldDate": "2026-12-05T00:00:00Z", "newDate": null }
          ]
        },
        {
          "id": "01a2f6b0-3c4d-7e5f-8a6b-7c8d9e0f1a2b",
          "type": "BLOCKING_TASK_DONE",
          "createdAt": "2026-12-05T11:42:17.204Z",
          "actor": { "id": "01a1fe30-8b72-7cdf-8965-2fc7f351b2d6", "email": "admin@local.test" },
          "task": {
            "id": "01a1ff0a-29d9-7ce0-8aa6-35946ef33442",
            "readableId": "TES-1",
            "title": "Design database schema",
            "projectId": "01a1fe30-8db3-7290-ae70-2491f1b53207",
            "projectName": "Test Project",
            "boardId": "01a1fe30-8db4-78f4-9027-e566a8130109"
          },
          "dateChanges": []
        },
        {
          "id": "01a2f3c1-5b7e-7a10-9c2d-3e4f5a6b7c8d",
          "type": "TASK_ASSIGNED",
          "createdAt": "2026-12-04T09:14:03.512Z",
          "actor": null,
          "task": null,
          "dateChanges": []
        }
      ]
    }
  }
}
```

## Errors

| Case | `extensions.code` | Message |
| ---- | ----------------- | ------- |
| `page` is 0 or less | `BAD_USER_INPUT` | Page must be 1 or more. |
| `pageSize` is under 1 or over 100 | `BAD_USER_INPUT` | Page size must be between 1 and 100. |
| No token, or an expired or invalid token | `AUTH_NOT_AUTHENTICATED` | The current user is not authorized to access this resource. |

There is no `NOT_FOUND`: every logged-in user has an inbox, even an empty one.

## Notes

- A page after the last one is not an error: `items` is empty and `totalCount` and `totalPages` still tell the real size.
- A user without notifications gets `totalCount: 0` and `totalPages: 0`.
- There is no read or unread state yet, and notifications can't be removed.
- Paging works the same way as in [`backlog`](backlog.md).
