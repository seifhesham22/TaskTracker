# updateTask

Changes the title, description, priority, dates and story points of an existing task. **Needs a token** (see [Authentication](../README.md#authentication)).

**Writers and the owner only**: the user in the token must be a `WRITER` or the `OWNER` of the project (see [Project access](../README.md#project-access)). A `READER` gets `AUTH_NOT_AUTHORIZED`. For anyone who isn't a member, the task doesn't seem to exist (`NOT_FOUND`).

Only the fields you send change:

- **Left out**: the field keeps its saved value.
- **Sent with a value**: the field gets the new value.
- **Sent as `null`**: the field is cleared. This works for `description`, `priority`, `startDate`, `dueDate` and `storyPoints`, but not `title`, which every task must have.

Everything is checked before anything is saved, so a refused update changes nothing, not even the fields that were valid.

A subtask is edited the same way, with the same checks, and stays under the same parent: there is no `parentTaskId` field, and sending one is refused by the schema. To remove a subtask, use [`deleteSubtask`](deleteSubtask.md).

The response is the same [`Task`](../types.md#task) type the [`tasks`](../queries/tasks.md) query returns.

[Back to the API index](../README.md)

## Input

| Field         | Type           | Required | Notes |
| ------------- | -------------- | -------- | ----- |
| `taskId`      | `UUID`         | yes      | Must be an existing task |
| `title`       | `String`       | no       | Not empty or only spaces, max 200 characters. Spaces around it are removed |
| `description` | `String`       | no       | `null` clears it. At most 10,000 characters, counted after the spaces around it are removed |
| `priority`    | [`TaskPriority`](../types.md#taskpriority) | no | `null` clears it |
| `startDate`   | `DateTime`     | no       | A day, e.g. `2026-11-02T00:00:00Z`. `null` clears it. See [Task dates](../task-dates.md) |
| `dueDate`     | `DateTime`     | no       | A day. Not before the start day; the same day is fine. `null` clears it. See [Task dates](../task-dates.md) |
| `storyPoints` | `Int`          | no       | A whole number from 0 to 100. `null` clears it. A sprint's `totalStoryPoints` adds these up (see [Story points total](addTasksToSprint.md#story-points-total)) |

When only one of the dates is sent, the other one is the saved value, and the due date still can't be before the start date.

## Returns

A [`Task`](../types.md#task).

## Example

```graphql
mutation {
  updateTask(
    input: {
      taskId: "01a18766-8315-7c9c-90fd-5657de973481"
      title: "Updated title"
      description: "Updated description"
      priority: HIGH
      startDate: "2026-11-02T00:00:00Z"
      dueDate: "2026-11-09T00:00:00Z"
    }
  ) {
    id
    readableId
    title
    description
    priority
    startDate
    dueDate
  }
}
```

## Response

```json
{
  "data": {
    "updateTask": {
      "id": "01a18766-8315-7c9c-90fd-5657de973481",
      "readableId": "TES-2",
      "title": "Updated title",
      "description": "Updated description",
      "priority": "HIGH",
      "startDate": "2026-11-02T00:00:00Z",
      "dueDate": "2026-11-09T00:00:00Z"
    }
  }
}
```

To clear the description and keep everything else:

```graphql
mutation {
  updateTask(input: { taskId: "01a18766-8315-7c9c-90fd-5657de973481", description: null }) {
    title
    description
  }
}
```

## Errors

| Case                                  | `extensions.code`        | Message |
| ------------------------------------- | ------------------------ | ------- |
| Title is empty, only spaces, or `null` | `BAD_USER_INPUT`        | Title cannot be empty or only spaces. |
| Title longer than 200 characters      | `BAD_USER_INPUT`         | Title cannot be longer than 200 characters. |
| Description longer than 10,000 characters | `BAD_USER_INPUT`     | Description cannot be longer than 10000 characters. |
| Due date before the start date        | `BAD_USER_INPUT`         | The due date cannot be before the start date. |
| Story points under 0 or over 100      | `BAD_USER_INPUT`         | Story points must be between 0 and 100. |
| Task does not exist, was deleted, or the user isn't a member of its project | `NOT_FOUND` | Task '…' was not found. |
| The user is a `READER` of the project | `AUTH_NOT_AUTHORIZED`    | Only writers and owners of the project can edit tasks. |
| The project is archived (see [Archived projects](../README.md#archived-projects)) | `PROJECT_ARCHIVED` | Project '…' is archived, so it can't change. The owner can restore it to make changes again. |
| `taskId` missing                      | (none)                   | Refused by the schema: the field is required and cannot be null. |
| No token, or an expired or invalid token | `AUTH_NOT_AUTHENTICATED` | The current user is not authorized to access this resource. |

## Notes

- Setting, changing or clearing `startDate` or `dueDate` notifies the other assignees of the task with `TASK_DATES_CHANGED`, with the old and new days. The same day sent again, with any time or offset, changes nothing and notifies nobody, and the other fields never notify. See [Date changes](../notifications.md#date-changes).
- Two edits of the same task at the same moment are saved one after the other: the later one is applied on top of the earlier one, and its history entry, and its date notification, show the value the earlier one saved.
- Every edit that changes something is recorded in the task's [history](../queries/taskHistory.md): one entry for the edit, with the value before and after of each field that changed. An edit that changes nothing records nothing.
