# createTask

Creates a task in a column of a board. The task's status is the category of that column (a column "In review" with category `IN_PROGRESS` gives the task status `IN_PROGRESS`). Without a `columnId`, the task goes into the board's first column, at the bottom. The database gives the task the next number in its project. With a `parentTaskId`, the new task is a subtask of that task.

**Needs a token**: send `Authorization: Bearer <accessToken>` (see [Authentication](../README.md#authentication)).

**Writers and the owner only**: the user in the token must be a `WRITER` or the `OWNER` of the project (see [Project access](../README.md#project-access)). A `READER` gets `AUTH_NOT_AUTHORIZED`. For anyone who isn't a member, the board doesn't seem to exist (`NOT_FOUND`).

[Back to the API index](../README.md)

## Input

| Field          | Type           | Required | Notes |
| -------------- | -------------- | -------- | ----- |
| `boardId`      | `UUID`         | yes      | Must be an existing board |
| `columnId`     | `UUID`         | no       | A column of that board. Default: the board's first column |
| `title`        | `String`       | yes      | Not empty or only spaces, max 200 characters |
| `description`  | `String`       | no       | At most 10,000 characters, counted after the spaces around it are removed. Line breaks inside it are kept. Empty or only spaces is saved as `null` |
| `assigneeId`   | `UUID`         | no       | Must be a member of the board's project |
| `priority`     | [`TaskPriority`](../types.md#taskpriority) | no | `LOW`, `MEDIUM`, `HIGH`, `CRITICAL` |
| `startDate`    | `DateTime`     | no       | A day, e.g. `2026-11-02T00:00:00Z`. See [Task dates](../task-dates.md) |
| `dueDate`      | `DateTime`     | no       | A day, e.g. `2026-11-05T00:00:00Z`. Not before the start day; the same day is fine. See [Task dates](../task-dates.md) |
| `parentTaskId` | `UUID`         | no       | Makes the task a subtask. The parent must be in the same project (it can be on another board of that project) |

## Returns

A [`TaskDto`](../types.md#taskdto).

## Example

```graphql
mutation {
  createTask(
    input: {
      boardId: "01a18766-48b5-7fb8-a04c-13e1bf648def"
      title: "Full task"
      description: "Some details"
      assigneeId: "01a18766-479c-7ec2-be3f-3c3a00989ad6"
      priority: HIGH
      startDate: "2026-11-02T00:00:00Z"
      dueDate: "2026-11-05T00:00:00Z"
    }
  ) {
    id
    readableId
    status
    columnName
    title
    description
    priority
    assigneeIds
    startDate
    dueDate
    parentTaskId
  }
}
```

## Response

```json
{
  "data": {
    "createTask": {
      "id": "01a18766-8315-7c9c-90fd-5657de973481",
      "readableId": "TES-2",
      "status": "BACKLOG",
      "columnName": "Backlog",
      "title": "Full task",
      "description": "Some details",
      "priority": "HIGH",
      "assigneeIds": ["01a18766-479c-7ec2-be3f-3c3a00989ad6"],
      "startDate": "2026-11-02T00:00:00Z",
      "dueDate": "2026-11-05T00:00:00Z",
      "parentTaskId": null
    }
  }
}
```

## Errors

| Case                                              | `extensions.code` | Message |
| ------------------------------------------------- | ----------------- | ------- |
| Title is empty or only spaces                     | `BAD_USER_INPUT`  | Title cannot be empty or only spaces. |
| Title longer than 200 characters                  | `BAD_USER_INPUT`  | Title cannot be longer than 200 characters. |
| Description longer than 10,000 characters         | `BAD_USER_INPUT`  | Description cannot be longer than 10000 characters. |
| Assignee is not in the project                    | `BAD_USER_INPUT`  | User '…' is not a member of project TES, so they can't be assigned to this task. |
| Board does not exist, was deleted, or the user isn't a member of its project | `NOT_FOUND` | Board '…' was not found. |
| The user is a `READER` of the project             | `AUTH_NOT_AUTHORIZED` | Only writers and owners of the project can create tasks. |
| The project is archived (see [Archived projects](../README.md#archived-projects)) | `PROJECT_ARCHIVED` | Project '…' is archived, so it can't change. The owner can restore it to make changes again. |
| Column is not on that board                       | `NOT_FOUND`       | Column '…' was not found on board '…'. |
| Board has no columns (and no `columnId` was sent) | `BAD_USER_INPUT`  | This board has no columns, so the task can't get a status. |
| Parent task does not exist, was deleted, or is in a project the user isn't a member of | `NOT_FOUND` | Parent task '…' was not found. |
| Parent task is in another project the user is also a member of | `BAD_USER_INPUT` | Parent task '…' is in another project. A subtask must be in the same project as its parent. |
| Due date before the start date                    | `BAD_USER_INPUT`  | The due date cannot be before the start date. |
| Title missing completely                          | (none)            | Refused by the schema: `title` is a required field and cannot be null. |
| No token, or an expired or invalid token | `AUTH_NOT_AUTHENTICATED` | The current user is not authorized to access this resource. |

## Notes

- Get a board id with `SELECT "Id" FROM boards;` and a user id with `SELECT "Id", "UserName" FROM "AspNetUsers";`.
- Several `createTask` calls in one request run one after another, so they get their numbers in that order.
- With an `assigneeId` of someone else, that member gets a `TASK_ASSIGNED` notification. See [Notifications](../notifications.md).
- Creating a task records nothing in its [history](../queries/taskHistory.md): the history starts with the first change after it.
