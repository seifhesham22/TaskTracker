# deleteSubtask

Deletes one subtask. Only that subtask is deleted: its parent and the parent's other subtasks don't change, and a task without a parent can't be deleted with it. The response returns the parent, so the frontend can update it at once.

**Ask the user to confirm first.** Deleting can't be undone from the app, so the web and mobile apps show a confirmation (for example "Delete TES-6 'Write tests'?") and call `deleteSubtask` only after the user confirms. The API deletes as soon as it is called.

**Needs a token**: send `Authorization: Bearer <accessToken>` (see [Authentication](../README.md#authentication)).

**Writers and the owner only**: the user in the token must be a `WRITER` or the `OWNER` of the task's project. A `READER` gets `AUTH_NOT_AUTHORIZED`. For anyone who isn't a member, the task doesn't seem to exist (`NOT_FOUND`). See [Project access](../README.md#project-access).

[Back to the API index](../README.md)

## Rules

- **Only subtasks.** The task must have a parent (`parentTaskId` isn't `null`). A task without a parent is refused, and nothing is deleted.
- **Nothing else is deleted.** The parent is never deleted or changed. A subtask that has subtasks of its own is refused, and the error lists them: delete those first, then the subtask. So deleting never removes more than the one subtask the user confirmed.
- **The parent can be completed without it.** A deleted subtask no longer counts when the parent is moved to `DONE` with [`moveTask`](moveTask.md). If it was the last subtask that wasn't done, the parent can now be completed.
- **Its dependencies stop counting.** The tasks it blocked aren't blocked by it anymore, and it disappears from every `blocks` and `blockedBy` list and from the [`schedule`](../queries/schedule.md) (the Gantt chart).
- **It is gone everywhere.** [`tasks`](../queries/tasks.md), [`backlog`](../queries/backlog.md), [`workload`](../queries/workload.md) and [`schedule`](../queries/schedule.md) leave it out, and every operation on it answers `NOT_FOUND`, including a second `deleteSubtask`. A new subtask can't be added under it either.
- The database keeps the row, marked as deleted with the time and the user who deleted it. Its number (e.g. `TES-6`) is never given to another task.

## Editing a subtask

Edit a subtask with [`updateTask`](updateTask.md) and move it with [`moveTask`](moveTask.md), like any task. The same rules and checks apply. A subtask always stays under the same parent: no mutation changes `parentTaskId`.

## Input

| Field    | Type    | Required | Notes |
| -------- | ------- | -------- | ----- |
| `taskId` | `UUID!` | yes      | The subtask to delete |

## Returns

A [`DeleteSubtaskPayload`](../types.md#deletesubtaskpayload): `deletedTaskId`, and `parentTask`, a [`Task`](../types.md#task).

## Example

```graphql
mutation {
  deleteSubtask(input: { taskId: "01a18766-a2b4-7c31-9d5e-2f6a7b8c9d01" }) {
    deletedTaskId
    parentTask {
      id
      readableId
      title
      status
    }
  }
}
```

## Response

```json
{
  "data": {
    "deleteSubtask": {
      "deletedTaskId": "01a18766-a2b4-7c31-9d5e-2f6a7b8c9d01",
      "parentTask": {
        "id": "01a18766-8315-7c9c-90fd-5657de973481",
        "readableId": "TES-5",
        "title": "Login page",
        "status": "IN_PROGRESS"
      }
    }
  }
}
```

After this, remove the deleted subtask from the screen, and refetch the parent's subtasks if the screen shows them, for example with `tasks(where: { parentTaskId: { eq: "<parent id>" } })`.

## Errors

| Case | `extensions.code` | Message |
| ---- | ----------------- | ------- |
| The task doesn't exist, was deleted, or the user isn't a member of its project | `NOT_FOUND` | Task '…' was not found. |
| The user is a `READER` | `AUTH_NOT_AUTHORIZED` | Only writers and owners of the project can delete subtasks. |
| The project is archived (see [Archived projects](../README.md#archived-projects)) | `PROJECT_ARCHIVED` | Project '…' is archived, so it can't change. The owner can restore it to make changes again. |
| The task has no parent | `BAD_USER_INPUT` | TES-5 is not a subtask. Only subtasks can be deleted. |
| The subtask has one subtask of its own | `BAD_USER_INPUT` | TES-6 has a subtask of its own: TES-8 (Write tests). Delete it first. |
| The subtask has several subtasks of its own | `BAD_USER_INPUT` | TES-6 has 2 subtasks of its own: TES-8 (Write tests), TES-9 (Review). Delete them first. |
| `taskId` is missing | (none) | Refused by the schema: the field is required |
| No token, or an expired or invalid token | `AUTH_NOT_AUTHENTICATED` | The current user is not authorized to access this resource. |

## Notes

- Two people at the same moment can't leave a subtask without its parent. If someone adds a subtask under it while it is being deleted, the delete is checked again before it saves and is refused with the error above. If the delete saves first, adding the subtask answers `NOT_FOUND` for the parent.
- There is no mutation to delete a task that isn't a subtask, or to restore a deleted subtask, yet.
