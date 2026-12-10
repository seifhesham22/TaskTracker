# addTaskComment

Posts a comment on a task, for the task's discussion. The server saves who wrote it (the user in the token) and when (the server's clock); the app sends only the text.

The response is the saved [`TaskComment`](../types.md#taskcomment), with its `author` and `createdAt`, exactly as [`taskComments`](../queries/taskComments.md) will return it. The app can add it to the end of the list without loading the list again.

**Needs a token**: send `Authorization: Bearer <accessToken>` (see [Authentication](../README.md#authentication)).

**Writers and the owner**: the user in the token must be a `WRITER` or the `OWNER` of the task's project. A `READER` gets `AUTH_NOT_AUTHORIZED`: readers can read the comments but not post. For anyone who isn't a member, the task doesn't seem to exist (`NOT_FOUND`). See [Project access](../README.md#project-access).

The apps can show the comment box only when the project's `role` is `WRITER` or `OWNER` (from [`projects`](../queries/projects.md)). The API refuses everyone else anyway.

[Back to the API index](../README.md)

## Rules

- **The text is required.** Spaces and line breaks around it are removed. A comment that is empty, or only spaces and line breaks, is refused.
- **Line breaks inside the text are kept**, so a comment can have several lines or a list.
- **At most 10,000 characters**, counted after the spaces around it are removed.
- The text is saved and returned as it was written. The API doesn't format it.
- Any task can get comments, subtasks included.
- **Posting doesn't change the task**: not its status, column, place in the backlog, assignees, dates or sprint.
- Several members can post at the same moment: every comment is saved, each with its own author and time.
- A refused request saves nothing.
- Comments can't be edited or deleted yet, and files can't be attached.

## Input

| Field    | Type      | Required | Notes |
| -------- | --------- | -------- | ----- |
| `taskId` | `UUID!`   | yes      | The task to comment on |
| `body`   | `String!` | yes      | The text: 1 to 10,000 characters, not only spaces |

## Returns

The saved [`TaskComment`](../types.md#taskcomment).

## Example

```graphql
mutation {
  addTaskComment(
    input: { taskId: "01a1ff0a-2a9f-797d-afa7-03fdc03b0dbc", body: "Can we use the new logo on this page?" }
  ) {
    id
    taskId
    body
    createdAt
    author {
      id
      email
    }
  }
}
```

## Response

```json
{
  "data": {
    "addTaskComment": {
      "id": "01a2f3c1-5b7e-7a10-9c2d-3e4f5a6b7c8d",
      "taskId": "01a1ff0a-2a9f-797d-afa7-03fdc03b0dbc",
      "body": "Can we use the new logo on this page?",
      "createdAt": "2026-12-05T09:14:03.512Z",
      "author": { "id": "01a1fe30-8b72-7cdf-8965-2fc7f351b2d6", "email": "admin@local.test" }
    }
  }
}
```

## Errors

| Case | `extensions.code` | Message |
| ---- | ----------------- | ------- |
| The task doesn't exist, was deleted, its project was deleted, or the user isn't a member of its project | `NOT_FOUND` | Task '…' was not found. |
| The user is a `READER` | `AUTH_NOT_AUTHORIZED` | Only writers and owners of the project can comment on tasks. |
| The project is archived (see [Archived projects](../README.md#archived-projects)) | `PROJECT_ARCHIVED` | Project '…' is archived, so it can't change. The owner can restore it to make changes again. |
| `body` is empty, or only spaces and line breaks | `BAD_USER_INPUT` | Comment cannot be empty or only spaces. |
| `body` is longer than 10,000 characters | `BAD_USER_INPUT` | Comment cannot be longer than 10000 characters. |
| A field is missing or `null` | (none) | Refused by the schema |
| No token, or an expired or invalid token | `AUTH_NOT_AUTHENTICATED` | The current user is not authorized to access this resource. |

The task and the user's role are checked before the text, so someone who isn't a member learns nothing about the task from the errors.
