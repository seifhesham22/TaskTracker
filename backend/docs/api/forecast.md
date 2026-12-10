# Forecast

The **planned finish estimate** of a project: the latest saved due date among its remaining tasks. It is based only on the dates saved on the tasks. It is not a prediction rescheduled through dependencies, and it is not a delivery guarantee. When a remaining task has no due date, there is no estimate: the forecast is incomplete and lists those tasks.

It is the `forecast` field of [`projectSummary`](queries/projectSummary.md). The server calculates it, so the web app, the mobile app and every member get the same result. Clients show it as it is and never calculate their own.

[Back to the API index](README.md)

## Asking for it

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
      dependencyConflicts {
        blockingTask { readableId title dueDate }
        blockedTask { readableId title startDate }
        overlapDays
      }
    }
  }
}
```

| Argument | Type | Required | Notes |
| -------- | ---- | -------- | ----- |
| `today` | `DateTime` | no | The viewer's own local day, sent as midnight UTC like a task date: see [Today](#today). Only the overdue flags depend on it. Left out, the server's day in UTC is used |

It returns a [`ProjectForecast`](types.md#projectforecast). Who can read it, and the errors, are the same as for [`projectSummary`](queries/projectSummary.md): any member of the project. Every task in it belongs to that project; nothing from another project is ever shown.

## Which tasks count

| Rule | Meaning |
| ---- | ------- |
| Remaining work | A task is remaining when its status is `BACKLOG`, `TO_DO` or `IN_PROGRESS` |
| Done and cancelled | `DONE` and `CANCELLED` tasks are not remaining work. Whatever their dates, they never extend the estimate or make it incomplete |
| Whole project | Every board of the project, and every task whether it is in the active sprint, another sprint or no sprint |
| Subtasks and parents | A subtask is a task of its own, and so is its parent while it isn't done. Each task is counted once. A parent's due date is never taken from its subtasks |
| Not counted | Deleted tasks (also deleted subtasks), tasks on deleted boards, and tasks of other projects. The same tasks as the counts of [`projectSummary`](queries/projectSummary.md), so `remainingTaskCount` is the `count` of `BACKLOG`, `TO_DO` and `IN_PROGRESS` added together |
| Not used | Story points, effort, sprints, assignees and priority. See [Story points](#story-points) |

## Status

| `status` | When | `plannedFinishDate` and `finishTask` | `incompleteReason` |
| -------- | ---- | ------------------------------------ | ------------------ |
| `CALCULATED` | Every remaining task has a `dueDate` | The latest due date, and the task due that day | `null` |
| `INCOMPLETE` | At least one remaining task has no `dueDate` | `null` | `MISSING_DUE_DATE` |
| `NO_REMAINING_WORK` | The project has no remaining tasks: all are done or cancelled, or it has no tasks at all | `null`, never today | `null` |

With `NO_REMAINING_WORK`, the counts are `0` and every list is empty.

## The planned finish

- **`plannedFinishDate` is the latest saved `dueDate` of the remaining tasks.** Dates are calendar days: see [Task dates](task-dates.md).
- **A due date alone is enough.** Start dates are not needed for the estimate.
- **`finishTask`** is the remaining task due on that day. When several are, it is the first of them in backlog order (see [`backlog`](queries/backlog.md#order)).
- **Nothing is moved, guessed or saved.** Overdue tasks and dependencies only add [warnings](#warnings); they never change the estimate.
- **Always the same result** for the same saved tasks, dependencies and `today`, for every member and every client.

| Remaining tasks | Result |
| --------------- | ------ |
| Due December 10 and December 15 | `CALCULATED`, December 15 |
| Due December 10, and one without a due date | `INCOMPLETE`, no date, that task in `missingDueDateTasks` |
| Due December 10 with no start date | `CALCULATED`, December 10 |
| Due December 10, and a done or cancelled task due December 20 | `CALCULATED`, December 10 |
| Due December 10, and a subtask outside the active sprint due December 18 | `CALCULATED`, December 18 |
| None, or all done or cancelled | `NO_REMAINING_WORK`, no date |

## Missing due dates

- A remaining task without a `dueDate` makes the forecast `INCOMPLETE`, with `incompleteReason: MISSING_DUE_DATE`. There is no `plannedFinishDate`, not even a guess: no earliest possible date, and no deadline taken from subtasks.
- `missingDueDateTasks` lists every such task in backlog order, with its `id`. `missingDueDateCount` says how many there are.
- A missing `startDate` alone never makes the forecast incomplete. A task with only a `startDate` misses its due date, so it is listed.
- To complete the forecast, set the due dates with [`updateTask`](mutations/updateTask.md), or move a task to `DONE` or `CANCELLED` if it is no work left. The next query has the estimate.
- The [warnings](#warnings) and their lists are still filled while the forecast is incomplete.

## Overdue tasks

- A remaining task is **overdue** when its `dueDate` is before the viewer's today. A task due today isn't overdue yet. That is the rule of [Today and overdue](task-dates.md#today-and-overdue), for the remaining tasks.
- `overdueTasks` lists them in backlog order, with their `id`, and `overdueCount` says how many there are. The warning `OVERDUE_TASKS` is set.
- **They are flagged, not moved.** Neither their dates nor the estimate are pushed to today. For example, with today December 12, a task due December 10 is overdue, and the estimate of a project whose last task is due December 15 stays December 15.
- A task without a `dueDate` is never overdue; it is in `missingDueDateTasks`.

### Today

"Today" is the viewer's own local day (see [Today and overdue](task-dates.md#today-and-overdue)). Send it in `today` as that day at midnight UTC, for example `2026-12-12T00:00:00Z`. Like a task date, the day is taken as it is written, so `2026-12-12T00:00:00+07:00` is December 12 too.

Without `today`, the server uses its own day in UTC, which can be a day off for users far from UTC. `today` changes only `overdueTasks`, `overdueCount` and the warnings `OVERDUE_TASKS` and `PLANNED_FINISH_IN_PAST`; the estimate, the missing due dates and the dependency conflicts don't depend on it.

### A planned finish in the past

When `plannedFinishDate` is before today, every remaining task is overdue and the warning `PLANNED_FINISH_IN_PAST` is set. The date stays as it is, the latest saved due date. Show it with an explicit "Overdue, needs replanning" warning, never as a future prediction.

## Dependency conflicts

- A dependency (see [`addTaskDependency`](mutations/addTaskDependency.md)) **conflicts** when the blocked task is planned to start on or before the day its blocking task is due: `blockedTask.startDate` is on or before `blockingTask.dueDate`.
- **Only when both dates are known.** Without the blocking task's `dueDate` or the blocked task's `startDate`, there is no conflict. A missing date or a missing link is never a missing input for the estimate.
- **Only between remaining tasks.** A dependency with a done or cancelled task on either side is no conflict.
- `overlapDays` is the number of days the blocked task is planned on or before its blocking task's due day, both days included: from the blocked task's `startDate` to the earlier of the two `dueDate`s, or to the blocking task's `dueDate` when the blocked task has none. The blocking task's `startDate` isn't used. For example:
  - a blocking task due December 12 and a blocked task from December 10 to 16 overlap 3 days (10, 11 and 12);
  - a blocking task from December 1 to 20 and a blocked task from December 10 to 12 overlap 3 days too: the blocked task's whole plan;
  - a blocked task starting on its blocking task's due day overlaps 1 day.
- Each conflict is listed once, in backlog order of the blocked task, then of the blocking task. The warning `DEPENDENCY_CONFLICTS` is set.
- **It is only a warning.** No date is moved, neither the saved ones nor the estimate. A blocking task from December 1 to 12 and a blocked task from December 10 to 16 give the estimate December 16, with one conflict of 3 days.
- It goes away when a `WRITER` or the `OWNER` changes the dates with [`updateTask`](mutations/updateTask.md), or when the blocking task is done.

## Warnings

`warnings` lists stable codes, in this order, and is empty when nothing needs attention. Clients turn each code into their own text.

| Code | When | Details in |
| ---- | ---- | ---------- |
| `PLANNED_FINISH_IN_PAST` | The status is `CALCULATED` and `plannedFinishDate` is before today | `plannedFinishDate` |
| `OVERDUE_TASKS` | At least one remaining task is overdue | `overdueTasks`, `overdueCount` |
| `DEPENDENCY_CONFLICTS` | At least one dependency conflicts | `dependencyConflicts` |

## Story points

Story points and effort are not used. They say how big a task is, not how many days it takes, and the team has no agreed conversion from points to days (no velocity). Turning them into days would be a guess, so the forecast only uses the saved dates.

## When it changes

It is calculated from the saved tasks each time it is asked for. Nothing is stored or cached, and there is no live update. The next query shows:

- a new, changed or cleared `dueDate` from [`updateTask`](mutations/updateTask.md), and a new `startDate` for the dependency conflicts;
- a status change from [`moveTask`](mutations/moveTask.md): a task moved to `DONE` or `CANCELLED` stops counting, and a task moved back counts again;
- a new task or subtask from [`createTask`](mutations/createTask.md), which makes the forecast `INCOMPLETE` while it has no due date;
- a subtask deleted with [`deleteSubtask`](mutations/deleteSubtask.md);
- a new dependency from [`addTaskDependency`](mutations/addTaskDependency.md), for the dependency conflicts;
- a new `today`, for the overdue flags.

The tasks and the dependencies are read at the same moment, so a change saved during the request is either fully in the forecast or not in it at all. Reading the forecast never changes anything. Send the query again after the screen's own changes, and when the screen is opened or comes back into view.

## Showing it

| `status` | Show |
| -------- | ---- |
| `CALCULATED` | "Planned finish (from saved due dates)" with the day of `plannedFinishDate`, and the task due then. Never call it a delivery date, a prediction or a deadline |
| `INCOMPLETE` | "Estimate incomplete" with `missingDueDateCount` and the tasks in `missingDueDateTasks`, so someone can add their due dates. No date |
| `NO_REMAINING_WORK` | That no work is left. No date, and not today |

- `PLANNED_FINISH_IN_PAST`: show the date with an "Overdue, needs replanning" warning.
- `OVERDUE_TASKS`: flag the tasks in `overdueTasks`.
- `DEPENDENCY_CONFLICTS`: show each conflict as a warning, for example "TES-4 overlaps TES-2 by 3 days".
- Read `plannedFinishDate` and the task dates as days: see [Reading a date](task-dates.md#reading-a-date).

## Response

Today is December 12. TES-1 is done. TES-2 is in progress from December 1 to 12. TES-3 is due December 10, without a start date. TES-4 is planned from December 10 to 16 and is blocked by TES-2. TES-5, a subtask of TES-2 outside the active sprint, is due December 15:

```json
{
  "data": {
    "projectSummary": {
      "forecast": {
        "status": "CALCULATED",
        "plannedFinishDate": "2026-12-16T00:00:00Z",
        "finishTask": { "readableId": "TES-4", "title": "Write API tests" },
        "remainingTaskCount": 4,
        "incompleteReason": null,
        "warnings": ["OVERDUE_TASKS", "DEPENDENCY_CONFLICTS"],
        "missingDueDateCount": 0,
        "missingDueDateTasks": [],
        "overdueCount": 1,
        "overdueTasks": [
          { "id": "01a1ff0a-2aad-7367-accf-7d8abbad53e6", "readableId": "TES-3", "title": "Set up CI pipeline", "dueDate": "2026-12-10T00:00:00Z" }
        ],
        "dependencyConflicts": [
          {
            "blockingTask": { "readableId": "TES-2", "title": "Build login page", "dueDate": "2026-12-12T00:00:00Z" },
            "blockedTask": { "readableId": "TES-4", "title": "Write API tests", "startDate": "2026-12-10T00:00:00Z" },
            "overlapDays": 3
          }
        ]
      }
    }
  }
}
```

TES-2 is due today, so it isn't overdue. The conflict doesn't move TES-4: the estimate stays its saved due date, December 16.

The same project after a new task TES-6, "Write release notes", is created with only a `startDate`:

```json
{
  "data": {
    "projectSummary": {
      "forecast": {
        "status": "INCOMPLETE",
        "plannedFinishDate": null,
        "finishTask": null,
        "remainingTaskCount": 5,
        "incompleteReason": "MISSING_DUE_DATE",
        "warnings": ["OVERDUE_TASKS", "DEPENDENCY_CONFLICTS"],
        "missingDueDateCount": 1,
        "missingDueDateTasks": [
          { "id": "01a1ff0a-2ae1-7527-8f90-fc659b941adb", "readableId": "TES-6", "title": "Write release notes" }
        ],
        "overdueCount": 1,
        "overdueTasks": [
          { "id": "01a1ff0a-2aad-7367-accf-7d8abbad53e6", "readableId": "TES-3", "title": "Set up CI pipeline", "dueDate": "2026-12-10T00:00:00Z" }
        ],
        "dependencyConflicts": [
          {
            "blockingTask": { "readableId": "TES-2", "title": "Build login page", "dueDate": "2026-12-12T00:00:00Z" },
            "blockedTask": { "readableId": "TES-4", "title": "Write API tests", "startDate": "2026-12-10T00:00:00Z" },
            "overlapDays": 3
          }
        ]
      }
    }
  }
}
```

Without TES-6 and with today December 17, the status is `CALCULATED` with `plannedFinishDate` December 16, and `warnings` is `["PLANNED_FINISH_IN_PAST", "OVERDUE_TASKS", "DEPENDENCY_CONFLICTS"]`: all four remaining tasks are overdue.

## Errors

| Case | `extensions.code` | Message |
| ---- | ----------------- | ------- |
| The project doesn't exist or was deleted, or the user isn't a member of it | `NOT_FOUND` | Project '…' was not found. |
| `today` isn't a valid `DateTime` | (none) | Refused by the schema before it runs |
| No token, or an expired or invalid token | `AUTH_NOT_AUTHENTICATED` | The current user is not authorized to access this resource. |

## Notes

- **Cancelled blockers.** A cancelled task is no remaining work, so it never makes a dependency conflict. [`moveTask`](mutations/moveTask.md) still refuses to start a task while any blocker isn't `DONE`, a cancelled one too.
- An archived project still has a forecast, for every member: see [Archived projects](README.md#archived-projects).
- The counts of [`projectSummary`](queries/projectSummary.md) and its forecast are read one after the other. When a change is saved between the two reads, `remainingTaskCount` can differ from the remaining counts in that one response; the next query agrees again.
- The forecast is only calculated when a request asks for the `forecast` field. It reads the project, its remaining tasks and its dependencies with three SQL queries. The fields of each task (`assignees`, `column`, …) are loaded with DataLoaders, once for the whole response.
- A full summary with its forecast, like the query above with `statuses`, stays well under the cost limit.
