# Forecast

When the open work of a project should be finished, calculated from the saved dates and dependencies of its tasks. When a date it needs is missing, there is no finish date: the forecast says it is incomplete and lists the tasks that miss dates.

It is the `forecast` field of [`projectSummary`](queries/projectSummary.md). The server calculates it, so the web app, the mobile app and every member get the same answer. Clients show it as it is and don't calculate their own.

**It is not a promise.** The finish date only follows from the plan as it is saved. Show it as a forecast ("Forecast finish"), never as a delivery date or a deadline.

[Back to the API index](README.md)

## Asking for it

```graphql
query {
  projectSummary(projectId: "01a182a9-9195-783d-baa3-8ffde80a5072") {
    forecast(today: "2026-12-05T00:00:00Z") {
      status
      finishDate
      finishTask { readableId title }
      openTaskCount
      missingDates { task { readableId title } missing }
      overdueTasks { readableId title dueDate }
      delayedTasks {
        task { readableId title startDate dueDate }
        blockedBy { readableId title }
        projectedStartDate
        projectedDueDate
      }
    }
  }
}
```

Who can read it, and the errors, are the same as for [`projectSummary`](queries/projectSummary.md): any member of the project.

| Argument | Type | Required | Notes |
| -------- | ---- | -------- | ----- |
| `today` | `DateTime` | no | The user's own local day, sent as midnight UTC like a task date: see [Today](#today). Only `overdueTasks` depends on it. Left out, the server's day in UTC is used |

It returns a [`ProjectForecast`](types.md#projectforecast).

## Which tasks count

| Rule | Meaning |
| ---- | ------- |
| Open tasks only | A task counts when its status is `BACKLOG`, `TO_DO` or `IN_PROGRESS`: the work that is left. `DONE` and `CANCELLED` tasks are left out, also as blockers |
| Whole project | Every board of the project counts, not one board |
| Subtasks | A subtask is a task of its own, with its own dates. It isn't tied to its parent's dates: each is planned with its own |
| Not counted | Deleted tasks (also deleted subtasks), tasks on deleted boards, and tasks of other projects. The same tasks as the counts of [`projectSummary`](queries/projectSummary.md), so `openTaskCount` is the `count` of `BACKLOG`, `TO_DO` and `IN_PROGRESS` added together |
| Not used | Story points, sprints, assignees and priority. See [Story points](#story-points) |

## Status

| `status` | When | `finishDate` and `finishTask` |
| -------- | ---- | ----------------------------- |
| `CALCULATED` | Every open task has a `startDate` and a `dueDate` | The calculated finish, and the task that ends then |
| `INCOMPLETE` | At least one open task has no `startDate` or no `dueDate` | `null`. `missingDates` lists every task that misses a date |
| `NO_OPEN_TASKS` | The project has no open tasks, also when it has no tasks at all | `null`. `openTaskCount` is `0` and every list is empty |

## How it is calculated

1. **Each open task is planned from its `startDate` to its `dueDate`.** Dates are calendar days, weekends included, and both days count: a task from December 5 to December 5 takes one day. See [Task dates](task-dates.md).
2. **A task starts after its blockers.** A task can't start before every open task that blocks it (see [`addTaskDependency`](mutations/addTaskDependency.md)) is finished. When a blocker ends on or after the task's start day, the task moves to start the day after that blocker's due day, and keeps its length in days.
3. **Moves add up along a chain.** A task that moves pushes the tasks it blocks, which push the tasks they block, and so on. Each task waits for the blocker that ends last.
4. **Done and cancelled blockers push nothing.** They are no work left.
5. **The finish is the last day.** `finishDate` is the latest due day of all the open tasks, after the moves. `finishTask` is the task that ends that day. When several end that day, it is the first of them in backlog order (see [`backlog`](queries/backlog.md#order)).

The calculation is the same every time: the same saved tasks, dependencies and `today` always give the same answer, for every member and every client. It doesn't guess anything and uses no other inputs.

### Example

Today is December 5. TES-1 blocks TES-2, TES-2 blocks TES-4, and TES-4 blocks the subtask TES-5:

| Task | Status | Saved dates | Blocked by | In the forecast |
| ---- | ------ | ----------- | ---------- | --------------- |
| TES-1 | `DONE` | Dec 1 to Dec 4 | | Left out: done |
| TES-2 | `IN_PROGRESS` | Dec 3 to Dec 9 | TES-1 | Dec 3 to Dec 9: TES-1 is done, so it pushes nothing |
| TES-3 | `TO_DO` | Dec 1 to Dec 4 | | Dec 1 to Dec 4, **overdue**: its due day is before today |
| TES-4 | `BACKLOG` | Dec 8 to Dec 10 (3 days) | TES-2 | Dec 10 to Dec 12, **delayed by TES-2**: TES-2 ends Dec 9 |
| TES-5 (subtask of TES-2) | `TO_DO` | Dec 11 to Dec 11 (1 day) | TES-4 | Dec 13 to Dec 13, **delayed by TES-4**: TES-4 now ends Dec 12 |

The forecast is `CALCULATED` with 4 open tasks, `finishDate` December 13 and `finishTask` TES-5. TES-3 is in `overdueTasks`, and TES-4 and TES-5 are in `delayedTasks`. The full response is under [Response](#response).

## Story points

Story points are not used. They say how big a task is, not how many days it takes, and the team has no agreed conversion from points to days (no velocity). Turning them into days would be a guess, so the forecast only uses the saved dates. A task's `storyPoints` never change the forecast.

## Missing dates

- An open task without a `startDate` or without a `dueDate` makes the forecast `INCOMPLETE`. There is no `finishDate` then, not even an estimate: that task could end any day.
- A task with only a `dueDate` (a deadline) counts as missing its start too: without a start, its length isn't known, so its blockers can't move it correctly.
- `missingDates` has one entry per such task, in backlog order, with the task and which dates it misses: `START_DATE`, `DUE_DATE` or both, in that order (see [`TaskDateField`](types.md#taskdatefield)).
- To complete the forecast, set the missing dates with [`updateTask`](mutations/updateTask.md), or move the task to `DONE` or `CANCELLED` if it is no work left. The next query calculates the finish.
- `overdueTasks` and `delayedTasks` are still filled for the tasks that can be planned. A task that waits for a blocker without dates, directly or further up a chain, can't be placed, so it isn't in `delayedTasks` until that blocker has dates.

## Overdue tasks

- `overdueTasks` lists the open tasks whose `dueDate` is before today, in backlog order. That is the rule of [Today and overdue](task-dates.md#today-and-overdue), for the open tasks.
- **They are flagged, not moved.** An overdue task keeps its dates in the forecast; it isn't moved to today. So `finishDate` can be in the past when the plan is behind. Show the overdue tasks next to the finish, so nobody reads an old date as the plan.
- A task without a `dueDate` is never overdue; it is in `missingDates`.

### Today

"Today" is the user's own local day (see [Today and overdue](task-dates.md#today-and-overdue)). Send it in `today` as that day at midnight UTC, for example `2026-12-05T00:00:00Z`. Like a task date, the day is taken as it is written, so `2026-12-05T00:00:00+07:00` is December 5 too.

Without `today`, the server uses its own day in UTC, which can be a day off for users far from UTC. `today` changes only `overdueTasks`; the finish, the delays and the missing dates don't depend on it.

## Delayed tasks

- `delayedTasks` lists the open tasks that their blockers push later than their saved dates, in backlog order.
- Each entry has the task with its saved dates, `blockedBy` (the blocker that sets its new start: the one that ends last, or the first of them in backlog order when several end that day), and its `projectedStartDate` and `projectedDueDate`.
- **The projected dates are never saved.** The task keeps its saved dates in [`tasks`](queries/tasks.md), [`backlog`](queries/backlog.md) and [`schedule`](queries/schedule.md), and nobody is notified. The API doesn't move dates by itself; a `WRITER` or the `OWNER` can move them with [`updateTask`](mutations/updateTask.md).
- A task whose blockers all end before its start day isn't delayed and isn't listed.

## When it changes

It is calculated from the saved tasks each time it is asked for. Nothing is stored or cached, and there is no live update. The next query shows:

- new, changed or cleared dates from [`updateTask`](mutations/updateTask.md);
- a new dependency from [`addTaskDependency`](mutations/addTaskDependency.md);
- a status change from [`moveTask`](mutations/moveTask.md): a task moved to `DONE` or `CANCELLED` leaves the forecast and stops pushing the tasks it blocks, and a task moved back counts again;
- a new open task or subtask from [`createTask`](mutations/createTask.md), which makes the forecast `INCOMPLETE` while it misses a date;
- a subtask deleted with [`deleteSubtask`](mutations/deleteSubtask.md);
- a new `today`, which changes `overdueTasks`.

The tasks and the dependencies are read at the same moment, so a change saved during the request is either fully in the forecast or not in it at all. Send the query again after the screen's own changes, and when the screen is opened or comes back into view.

## Showing it

| `status` | Show |
| -------- | ---- |
| `CALCULATED` | "Forecast finish" with the day of `finishDate` and the task that ends then. Never call it a delivery date |
| `INCOMPLETE` | "Forecast incomplete" and the tasks in `missingDates` with what each one misses, so someone can add the dates. No date |
| `NO_OPEN_TASKS` | That nothing is left to do. No date |

- With any status, show `overdueTasks` and `delayedTasks` when they aren't empty.
- Read `finishDate`, `projectedStartDate` and `projectedDueDate` as days, like task dates: see [Reading a date](task-dates.md#reading-a-date).

## Response

The [example](#example) above, for the query under [Asking for it](#asking-for-it):

```json
{
  "data": {
    "projectSummary": {
      "forecast": {
        "status": "CALCULATED",
        "finishDate": "2026-12-13T00:00:00Z",
        "finishTask": { "readableId": "TES-5", "title": "Show login errors" },
        "openTaskCount": 4,
        "missingDates": [],
        "overdueTasks": [
          { "readableId": "TES-3", "title": "Set up CI pipeline", "dueDate": "2026-12-04T00:00:00Z" }
        ],
        "delayedTasks": [
          {
            "task": { "readableId": "TES-4", "title": "Write API tests", "startDate": "2026-12-08T00:00:00Z", "dueDate": "2026-12-10T00:00:00Z" },
            "blockedBy": { "readableId": "TES-2", "title": "Build login page" },
            "projectedStartDate": "2026-12-10T00:00:00Z",
            "projectedDueDate": "2026-12-12T00:00:00Z"
          },
          {
            "task": { "readableId": "TES-5", "title": "Show login errors", "startDate": "2026-12-11T00:00:00Z", "dueDate": "2026-12-11T00:00:00Z" },
            "blockedBy": { "readableId": "TES-4", "title": "Write API tests" },
            "projectedStartDate": "2026-12-13T00:00:00Z",
            "projectedDueDate": "2026-12-13T00:00:00Z"
          }
        ]
      }
    }
  }
}
```

The same project after a new task TES-6, "Write release notes", is created with only a `dueDate`:

```json
{
  "data": {
    "projectSummary": {
      "forecast": {
        "status": "INCOMPLETE",
        "finishDate": null,
        "finishTask": null,
        "openTaskCount": 5,
        "missingDates": [
          { "task": { "readableId": "TES-6", "title": "Write release notes" }, "missing": ["START_DATE"] }
        ],
        "overdueTasks": [
          { "readableId": "TES-3", "title": "Set up CI pipeline", "dueDate": "2026-12-04T00:00:00Z" }
        ],
        "delayedTasks": [
          {
            "task": { "readableId": "TES-4", "title": "Write API tests", "startDate": "2026-12-08T00:00:00Z", "dueDate": "2026-12-10T00:00:00Z" },
            "blockedBy": { "readableId": "TES-2", "title": "Build login page" },
            "projectedStartDate": "2026-12-10T00:00:00Z",
            "projectedDueDate": "2026-12-12T00:00:00Z"
          },
          {
            "task": { "readableId": "TES-5", "title": "Show login errors", "startDate": "2026-12-11T00:00:00Z", "dueDate": "2026-12-11T00:00:00Z" },
            "blockedBy": { "readableId": "TES-4", "title": "Write API tests" },
            "projectedStartDate": "2026-12-13T00:00:00Z",
            "projectedDueDate": "2026-12-13T00:00:00Z"
          }
        ]
      }
    }
  }
}
```

## Errors

| Case | `extensions.code` | Message |
| ---- | ----------------- | ------- |
| The project doesn't exist or was deleted, or the user isn't a member of it | `NOT_FOUND` | Project '…' was not found. |
| `today` isn't a valid `DateTime` | (none) | Refused by the schema before it runs |
| No token, or an expired or invalid token | `AUTH_NOT_AUTHENTICATED` | The current user is not authorized to access this resource. |

## Notes

- **Cancelled blockers.** In the forecast, a cancelled blocker pushes nothing, because it is no work left. [`moveTask`](mutations/moveTask.md) still refuses to start a task while any blocker isn't `DONE`, a cancelled one too.
- An archived project still has a forecast, for every member: see [Archived projects](README.md#archived-projects).
- The counts of [`projectSummary`](queries/projectSummary.md) and its forecast are read one after the other. When a change is saved between the two reads, `openTaskCount` can differ from the open counts in that one response; the next query agrees again.
- The forecast is only calculated when a request asks for the `forecast` field. It reads the project, its open tasks and its dependencies with three SQL queries. The fields of each task (`assignees`, `column`, …) are loaded with DataLoaders, once for the whole response.
- A full summary with its forecast, like the query above with `statuses`, stays well under the cost limit.
