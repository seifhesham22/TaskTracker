# projectSummary

How the tasks of a project are spread over the statuses: for each status, how many tasks are in it and what share of all the tasks that is. It is made for a project summary screen, for example a bar or pie chart with the numbers next to it.

It also has the project's `forecast`: the planned finish estimate, which is the latest saved due date of its remaining tasks, or why there is none yet. See [Forecast](../forecast.md).

The numbers are counted from the saved tasks each time the query runs, with the same rules as the [backlog](backlog.md) and the boards ([`tasks`](tasks.md)), so they always agree with them. Nothing is stored for it.

**Needs a token**: send `Authorization: Bearer <accessToken>` (see [Authentication](../README.md#authentication)).

**Any member**: a `READER`, `WRITER` or the `OWNER` of the project can read it. For anyone who isn't a member, the project doesn't seem to exist (`NOT_FOUND`). See [Project access](../README.md#project-access).

[Back to the API index](../README.md)

## What counts

| Rule | Meaning |
| ---- | ------- |
| Status | A task's status is the category of the column it is in: the same `status` the [`tasks`](tasks.md) and [`backlog`](backlog.md) queries return for it. Columns with the same category are added together, also when they are on different boards |
| Whole project | Every board of the project counts, not one board |
| Subtasks | A subtask is a task of its own: it counts once, under its own status. A parent counts under its own status, whatever the status of its subtasks. `subtaskCount` says how many of a count are subtasks, so `count - subtaskCount` is the number of tasks that are not subtasks |
| Cancelled | Tasks in a `CANCELLED` column count under `CANCELLED` and are part of `totalCount` |
| Not counted | Deleted tasks (also deleted subtasks), tasks on deleted boards, and tasks of other projects |
| Same as the backlog | `totalCount` is the `totalCount` of `backlog(projectId)` without search or filters, and each status's `count` is the `totalCount` of `backlog` filtered on that status. The database counts everything in one go, never by adding up pages, so no task is counted twice or missed |

## Zero totals

- `statuses` always has all five statuses, in this order: `BACKLOG`, `TO_DO`, `IN_PROGRESS`, `DONE`, `CANCELLED`. A status without tasks is there with `count: 0` and `percent: 0`.
- A project without tasks is not an error: `totalCount` is `0`, and every `count`, `subtaskCount` and `percent` is `0`.

## Percent

`percent` is `count / totalCount × 100`, rounded to 2 decimals. Because of the rounding, the percents can add up to a little more or less than 100, for example `33.33 + 33.33 + 33.33 = 99.99`. To size a chart exactly, use `count` and `totalCount`.

## Forecast

Ask for `forecast` to get the planned finish estimate of the remaining tasks:

```graphql
query {
  projectSummary(projectId: "01a182a9-9195-783d-baa3-8ffde80a5072") {
    forecast(today: "2026-12-12T00:00:00Z") {
      status
      plannedFinishDate
      finishTask { readableId title }
      remainingTaskCount
      incompleteReason
      warnings
      missingDueDateCount
      missingDueDateTasks { id readableId title }
      overdueCount
      overdueTasks { id readableId title dueDate }
      dependencyConflicts { blockingTask { readableId } blockedTask { readableId } overlapDays }
    }
  }
}
```

- `plannedFinishDate` is the latest saved due date of the remaining tasks (`BACKLOG`, `TO_DO` and `IN_PROGRESS`). It is an estimate from saved dates, not a prediction or a delivery guarantee.
- `status` is `CALCULATED` with a `plannedFinishDate`, `INCOMPLETE` when a remaining task has no due date (then `plannedFinishDate` is `null`, `incompleteReason` is `MISSING_DUE_DATE` and `missingDueDateTasks` lists those tasks), or `NO_REMAINING_WORK`. A due date alone is enough.
- `warnings` has stable codes: `PLANNED_FINISH_IN_PAST`, `OVERDUE_TASKS` and `DEPENDENCY_CONFLICTS`. Overdue tasks and dependency conflicts are flagged; no date is ever moved.
- `today` is the viewer's local day. It only decides which tasks are overdue; left out, the server's day in UTC is used.
- `remainingTaskCount` is the `count` of `BACKLOG`, `TO_DO` and `IN_PROGRESS` added together.
- The forecast is only calculated when the request asks for it, and never changes the saved dates.

The rules, the statuses, the warnings, what to show and full responses are in [Forecast](../forecast.md).

## When the numbers change

- Every request counts the saved tasks again. Nothing is cached, and there is no live update: the screen sees changes when it sends the query again.
- The next query shows a change at once after [`createTask`](../mutations/createTask.md) (a new task or subtask), [`moveTask`](../mutations/moveTask.md) (a new status) and [`deleteSubtask`](../mutations/deleteSubtask.md) (one task less).
- Changes that don't touch the status, like [`updateTask`](../mutations/updateTask.md), [`assignTask`](../mutations/assignTask.md) or putting a task in a sprint, leave the counts as they are.
- The `forecast` also changes with new due dates from [`updateTask`](../mutations/updateTask.md), and its dependency conflicts with new start dates and new dependencies from [`addTaskDependency`](../mutations/addTaskDependency.md). See [When it changes](../forecast.md#when-it-changes).
- A change that fails is not saved, so it doesn't change the numbers either.
- Send the query again after the screen's own changes, and when the screen is opened or comes back into view. Changes made by other members show up at the next query.

## Arguments

| Argument    | Type    | Required | Notes |
| ----------- | ------- | -------- | ----- |
| `projectId` | `UUID!` | yes      | |

## Returns

A [`ProjectSummary`](../types.md#projectsummary):

- `projectId`: the project.
- `totalCount`: the number of tasks counted, subtasks included.
- `subtaskCount`: how many of them are subtasks.
- `statuses`: one [`StatusCount`](../types.md#statuscount) per status, with its `count`, `subtaskCount` and `percent`.
- `forecast(today)`: a [`ProjectForecast`](../types.md#projectforecast), calculated only when it is asked for. See [Forecast](#forecast).

## Example

```graphql
query {
  projectSummary(projectId: "01a182a9-9195-783d-baa3-8ffde80a5072") {
    totalCount
    subtaskCount
    statuses { status count subtaskCount percent }
  }
}
```

## Response

```json
{
  "data": {
    "projectSummary": {
      "totalCount": 12,
      "subtaskCount": 3,
      "statuses": [
        { "status": "BACKLOG", "count": 4, "subtaskCount": 1, "percent": 33.33 },
        { "status": "TO_DO", "count": 3, "subtaskCount": 1, "percent": 25 },
        { "status": "IN_PROGRESS", "count": 2, "subtaskCount": 0, "percent": 16.67 },
        { "status": "DONE", "count": 3, "subtaskCount": 1, "percent": 25 },
        { "status": "CANCELLED", "count": 0, "subtaskCount": 0, "percent": 0 }
      ]
    }
  }
}
```

## Errors

| Case | `extensions.code` | Message |
| ---- | ----------------- | ------- |
| The project doesn't exist or was deleted, or the user isn't a member of it | `NOT_FOUND` | Project '…' was not found. |
| `today` of `forecast` isn't a valid `DateTime` | (none) | Refused by the schema before it runs |
| No token, or an expired or invalid token | `AUTH_NOT_AUTHENTICATED` | The current user is not authorized to access this resource. |

## Notes

- To list the tasks behind a number, use [`backlog`](backlog.md) with `where: { status: { eq: IN_PROGRESS } }`: its `totalCount` is the same as that status's `count`.
- To show only tasks that are not subtasks, use `count - subtaskCount`. [`backlog`](backlog.md) with `where: { parentTaskId: { eq: null } }` lists those tasks.
