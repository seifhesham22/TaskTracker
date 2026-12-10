# schedule

Returns everything a timeline (Gantt chart) of one project needs, in one request: every task of the project with its saved dates, and every dependency between them ("this task blocks that one").

The dates are the saved ones. The API doesn't calculate or guess dates, and clients shouldn't either: a task is drawn at its `startDate` and `dueDate` as they are. How dates work (days, time zones, which dates a task can have) is in [Task dates](../task-dates.md).

The [forecast](../forecast.md) of [`projectSummary`](projectSummary.md) gives the planned finish estimate, the latest saved due date of the remaining tasks, and warns about dependencies whose saved dates overlap (`dependencyConflicts`). It never moves a date, so the schedule and the forecast always show the same saved days. A timeline can mark the arrows of `dependencyConflicts` as warnings.

**Needs a token**: send `Authorization: Bearer <accessToken>` (see [Authentication](../README.md#authentication)).

**Members only**: the user in the token must be a member of the project, with any role (`READER`, `WRITER` or `OWNER`). For anyone else the project doesn't seem to exist: they get the same `NOT_FOUND` as for an unknown id. See [Project access](../README.md#project-access).

[Back to the API index](../README.md)

## Arguments

| Argument    | Type    | Required | Notes |
| ----------- | ------- | -------- | ----- |
| `projectId` | `UUID!` | yes      | The `id` from [`projects`](projects.md) |

## Returns

A [`ProjectSchedule`](../types.md#projectschedule):

| Field          | Notes |
| -------------- | ----- |
| `projectId`    | The project that was asked for |
| `tasks`        | Every task of the project, as [`Task`](../types.md#task), in backlog order |
| `dependencies` | Every dependency between those tasks, as [`ScheduleDependency`](../types.md#scheduledependency): `blockingTaskId` must be done before `blockedTaskId` |

### Which tasks are listed

- **All tasks of the project, on all its boards**: tasks with both dates, with one date, and with no dates; open, done and cancelled tasks; subtasks too (`parentTaskId` points to their parent). The client chooses what to draw; see [Which dates a task can have](../task-dates.md#which-dates-a-task-can-have).
- Deleted tasks and tasks on deleted boards are left out.
- Each task has a stable `id` and `readableId` (for example `TES-12`) that never change, and its `boardId`, so the client can group or filter by board.
- The order is the backlog order (see [`backlog`](backlog.md#order)), which is the same for every member. A timeline may sort its rows differently, for example by start date.

### Which dependencies are listed

- Each dependency once, as an arrow **from `blockingTaskId` to `blockedTaskId`**: the blocking task must be done before the blocked one.
- Only between tasks of the `tasks` list, so both ends are always in the response. A dependency with a deleted task, or with a task on a deleted board, is left out.
- In backlog order of the blocking task, then of the blocked task.
- The same dependencies as [`Task.blocks` and `Task.blockedBy`](../types.md#task), but as one flat list, which is easier and cheaper for drawing arrows.

## Keeping the timeline up to date

The response is always what is saved at that moment. After a change that affects the timeline, ask for `schedule` again:

- [`updateTask`](../mutations/updateTask.md) with new dates;
- [`createTask`](../mutations/createTask.md);
- [`addTaskDependency`](../mutations/addTaskDependency.md);
- [`moveTask`](../mutations/moveTask.md), if the timeline shows the status.

The API doesn't push changes made by other people; reload the schedule when the timeline page opens or is refreshed.

## Example

```graphql
query GetSchedule($projectId: UUID!) {
  schedule(projectId: $projectId) {
    projectId
    tasks {
      id
      readableId
      title
      status
      startDate
      dueDate
      boardId
      parentTaskId
      assignees { id userName }
    }
    dependencies {
      blockingTaskId
      blockedTaskId
    }
  }
}
```

Variables:

```json
{ "projectId": "01a182a9-9195-783d-baa3-8ffde80a5072" }
```

## Response

TES-1 is planned from December 1 to 4, TES-2 from December 5 to 11 and must wait for TES-1, and TES-3 has no dates yet:

```json
{
  "data": {
    "schedule": {
      "projectId": "01a182a9-9195-783d-baa3-8ffde80a5072",
      "tasks": [
        {
          "id": "01a1ff0a-29d9-7ce0-8aa6-35946ef33442",
          "readableId": "TES-1",
          "title": "Design database schema",
          "status": "DONE",
          "startDate": "2026-12-01T00:00:00Z",
          "dueDate": "2026-12-04T00:00:00Z",
          "boardId": "01a182a9-91a0-7c3e-8d11-2f3a4b5c6d7e",
          "parentTaskId": null,
          "assignees": [{ "id": "01a16d7c-206a-7a6e-8d2e-eefb47c4dc77", "userName": "admin@local.test" }]
        },
        {
          "id": "01a1ff0a-2a9f-797d-afa7-03fdc03b0dbc",
          "readableId": "TES-2",
          "title": "Build login page",
          "status": "IN_PROGRESS",
          "startDate": "2026-12-05T00:00:00Z",
          "dueDate": "2026-12-11T00:00:00Z",
          "boardId": "01a182a9-91a0-7c3e-8d11-2f3a4b5c6d7e",
          "parentTaskId": null,
          "assignees": []
        },
        {
          "id": "01a1ff0a-2aad-7367-accf-7d8abbad53e6",
          "readableId": "TES-3",
          "title": "Set up CI pipeline",
          "status": "BACKLOG",
          "startDate": null,
          "dueDate": null,
          "boardId": "01a182a9-91a0-7c3e-8d11-2f3a4b5c6d7e",
          "parentTaskId": null,
          "assignees": []
        }
      ],
      "dependencies": [
        {
          "blockingTaskId": "01a1ff0a-29d9-7ce0-8aa6-35946ef33442",
          "blockedTaskId": "01a1ff0a-2a9f-797d-afa7-03fdc03b0dbc"
        }
      ]
    }
  }
}
```

## Errors

| Case | `extensions.code` | Message |
| ---- | ----------------- | ------- |
| The project doesn't exist, was deleted, or the user isn't a member of it (or no longer is) | `NOT_FOUND` | Project '…' was not found. |
| `projectId` missing | (none) | Refused by the schema: the argument is required and cannot be null. |
| No token, or an expired or invalid token | `AUTH_NOT_AUTHENTICATED` | The current user is not authorized to access this resource. |

```json
{
  "errors": [
    {
      "message": "Project '01a182a9-9195-783d-baa3-8ffde80a5072' was not found.",
      "path": ["schedule"],
      "extensions": { "code": "NOT_FOUND" }
    }
  ],
  "data": null
}
```

## Notes

- The tasks and the dependencies are read with two SQL queries. `status`, `column` and `assignees` are loaded with DataLoaders, once for all the tasks in the response.
- A full timeline query like the example stays well under the cost limit.
- The list isn't paged: it has every task of the project.
