# taskComments

Returns the discussion of one task: its comments, oldest first, one page at a time. Each comment shows who wrote it and when.

**Needs a token**: send `Authorization: Bearer <accessToken>` (see [Authentication](../README.md#authentication)).

**Members only**: the user in the token must be a member of the task's project, with any role (`READER`, `WRITER` or `OWNER`). For anyone else, including someone who was removed from the project, the task doesn't seem to exist: they get the same `NOT_FOUND` as for an unknown id. See [Project access](../README.md#project-access).

Comments are posted with [`addTaskComment`](../mutations/addTaskComment.md).

[Back to the API index](../README.md)

## Arguments

| Argument   | Type    | Required | Notes |
| ---------- | ------- | -------- | ----- |
| `taskId`   | `UUID!` | yes      | Any task, subtasks included |
| `page`     | `Int!`  | no, default `1` | 1 or more |
| `pageSize` | `Int!`  | no, default `20` | From 1 to 100 |

## Order

Oldest first, in the order the comments were posted: by `createdAt`, then by `id` for comments saved at the same moment. The order is the same for every member and every request, so pages never repeat or skip a comment.

- **A new comment always goes at the end.** It can only appear on the last page, so the pages before it never change.
- To open the discussion at the newest comments, ask for page 1, then for the page `totalPages`.
- The list doesn't update by itself. To see comments posted since the screen was loaded, ask for the last page again.

## Returns

A [`TaskCommentPage`](../types.md#taskcommentpage).

## Example

```graphql
query {
  taskComments(taskId: "01a1ff0a-2a9f-797d-afa7-03fdc03b0dbc", page: 1, pageSize: 20) {
    totalCount
    totalPages
    hasNextPage
    items {
      id
      body
      createdAt
      author {
        id
        email
      }
    }
  }
}
```

## Response

```json
{
  "data": {
    "taskComments": {
      "totalCount": 2,
      "totalPages": 1,
      "hasNextPage": false,
      "items": [
        {
          "id": "01a2f3c1-5b7e-7a10-9c2d-3e4f5a6b7c8d",
          "body": "Can we use the new logo on this page?",
          "createdAt": "2026-12-05T09:14:03.512Z",
          "author": { "id": "01a1fe30-8b72-7cdf-8965-2fc7f351b2d6", "email": "admin@local.test" }
        },
        {
          "id": "01a2f3c4-0d1e-7f20-8a3b-4c5d6e7f8091",
          "body": "Yes, it is in Figma.",
          "createdAt": "2026-12-05T09:20:41.087Z",
          "author": { "id": "01a1fe30-8bb0-7d55-9e66-7f8091a2b3c4", "email": "user1@local.test" }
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
- A task without comments returns `totalCount: 0` and `totalPages: 0`.
- A member who leaves the project keeps their comments: they still show with their `author`.
- The comments of a deleted subtask can't be read any more: the subtask answers `NOT_FOUND`.
- Page and page size are checked before membership, so a wrong value comes back as `BAD_USER_INPUT` for anyone. That tells nothing about the task.
- Paging works the same way as in [`backlog`](backlog.md).
