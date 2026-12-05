# notifications

Returns the inbox of the logged-in user: their own notifications, newest first, one page at a time. Each one says what happened (`type`), when (`createdAt`), who did it (`actor`) and which task it is about (`task`), with the ids the app needs to open that task.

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

| The user now | `task` | `actor` |
| ------------ | ------ | ------- |
| Is a member of the project, and the task, its board and the project still exist | The task | Who did it |
| Is a member, but the task (a deleted subtask) or its board was deleted | `null` | Who did it |
| Isn't a member any more, or the project was deleted | `null` | `null` |

- Any role can open the task: `READER`, `WRITER` or `OWNER`.
- Added back to the project, the user sees the task and who did it again.
- `actor` is also `null` when the account of the user who made the change was deleted.
- `task` is the task as it is now, not as it was: a renamed task shows its new title.

## Opening the task

`task.projectId`, `task.boardId` and `task.id` are what the app needs to open the task on its board.

- When `task` is `null`, show the notification without a link, for example "This task is no longer available".
- A link the app kept from an earlier answer stays safe: after the user loses access, [`board`](board.md), [`tasks`](tasks.md) and [`taskComments`](taskComments.md) answer `NOT_FOUND` for it, like for any other project they aren't in.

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
        boardId
      }
    }
  }
}
```

## Response

The newest notification is about a task the user can open. The older one is from a project the user was removed from, so it shows no task and nobody.

```json
{
  "data": {
    "notifications": {
      "totalCount": 2,
      "totalPages": 1,
      "hasNextPage": false,
      "items": [
        {
          "id": "01a2f6b0-3c4d-7e5f-8a6b-7c8d9e0f1a2b",
          "type": "BLOCKING_TASK_DONE",
          "createdAt": "2026-12-05T11:42:17.204Z",
          "actor": { "id": "01a1fe30-8b72-7cdf-8965-2fc7f351b2d6", "email": "admin@local.test" },
          "task": {
            "id": "01a1ff0a-2a9f-797d-afa7-03fdc03b0dbc",
            "readableId": "TES-4",
            "title": "Login API",
            "projectId": "01a1ff09-6e42-7b3a-9d1c-5f2e8a7b6c40",
            "boardId": "01a1ff09-6e5c-7d1f-8b3a-2c4e6f8a0b12"
          }
        },
        {
          "id": "01a2f3c1-5b7e-7a10-9c2d-3e4f5a6b7c8d",
          "type": "TASK_ASSIGNED",
          "createdAt": "2026-12-04T09:14:03.512Z",
          "actor": null,
          "task": null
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
