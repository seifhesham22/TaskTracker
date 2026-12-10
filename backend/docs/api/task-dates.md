# Task dates

How `startDate` and `dueDate` work, for every client: task details, the board, the backlog and the Gantt chart. The rules are the same in [`createTask`](mutations/createTask.md), [`updateTask`](mutations/updateTask.md) and every query that returns a task. A sprint's `startDate` and `endDate` (set when it starts, see [`startSprint`](mutations/startSprint.md)) are days in exactly the same way.

[Back to the API index](README.md)

## A date is a day

A task's dates are **calendar days**, not moments. They are saved and returned as midnight UTC:

```
"startDate": "2026-12-05T00:00:00Z"
```

That is **December 5 for every user, in every time zone**. A user in Vladivostok and a user in Los Angeles see the same day. There is no time of day and no time zone to convert.

## Sending a date

Send the day at midnight UTC: `YYYY-MM-DDT00:00:00Z`, for example `2026-12-05T00:00:00Z`.

Any other time or offset is accepted too, and the API keeps **the day as it is written** in what was sent:

| Sent | Saved and returned |
| ---- | ------------------ |
| `2026-12-05T00:00:00Z` | `2026-12-05T00:00:00Z` |
| `2026-12-05T15:30:00Z` | `2026-12-05T00:00:00Z` |
| `2026-12-05T00:00:00+07:00` | `2026-12-05T00:00:00Z` |
| `2026-12-05T21:30:00-08:00` | `2026-12-05T00:00:00Z` |

So a client that sends local midnight with its offset still gets the day the user picked.

## Reading a date

- The day is the **first 10 characters**: `"2026-12-05T00:00:00Z".slice(0, 10)` is `"2026-12-05"`. In JavaScript, the `getUTCFullYear()`, `getUTCMonth()` and `getUTCDate()` methods give the same day.
- **Don't use local-time methods** (`getDate()`, `toLocaleDateString()` without `timeZone: 'UTC'`). They show the day before for users west of UTC, for example in the US.
- Every response returns the same value for the same task: `createTask`, `updateTask`, `tasks`, `backlog`, `workload`, `schedule`, `moveTask`, … So task details, the board and the Gantt always agree. The Gantt chart gets its tasks and dependencies from [`schedule`](queries/schedule.md).

## Which dates a task can have

Each date is optional. `null` means "not set".

| `startDate` | `dueDate` | Meaning | On a Gantt chart |
| ----------- | --------- | ------- | ---------------- |
| set | set | Planned from the start day to the due day | A bar |
| `null` | set | Only a deadline | A deadline marker on the due day |
| set | `null` | Started, end not planned yet | An open bar, or not drawn |
| `null` | `null` | Not scheduled | Not drawn, or listed as not scheduled |

The drawing is the designer's choice; the meaning of the data is the same for every client.

## Rules

- **Both days count.** A task whose start and due are the same day takes **one day**. Its length in days is `(due − start) / 1 day + 1`. Both values are midnight UTC, so the difference is always a whole number of days.
- **The due day can't be before the start day.** The same day is fine. This is checked whenever a date changes:
  - in `createTask`;
  - in `updateTask` with both dates;
  - in `updateTask` with only one date, which is checked against the saved other one.
- **A refused request saves nothing**, not even the other fields sent with it, such as a new title.
- In `updateTask`, a date that is **left out keeps its saved value**, and a date **sent as `null` is cleared**. See [`updateTask`](mutations/updateTask.md).
- **A new saved day notifies the task's other assignees.** The same day with another time or offset is not a change. See [Date changes](notifications.md#date-changes).

## Today and overdue

"Today" is **the user's own local date**, because a day starts at different moments around the world. A task is **overdue** when its due day is before the user's today and its status isn't `DONE`.

```js
const now = new Date();
const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const overdue = task.dueDate !== null && task.dueDate.slice(0, 10) < today && task.status !== 'DONE';
```

The Gantt chart's "today" line uses the same local date. The project's [forecast](forecast.md) takes it in its `today` argument, so its `overdueTasks` match the app's overdue flags for the remaining tasks. The forecast never moves a date to today.

## Examples

Plan a task from December 5 to December 9:

```graphql
mutation {
  updateTask(input: { taskId: "01a18766-8315-7c9c-90fd-5657de973481", startDate: "2026-12-05T00:00:00Z", dueDate: "2026-12-09T00:00:00Z" }) {
    readableId
    startDate
    dueDate
  }
}
```

```json
{
  "data": {
    "updateTask": {
      "readableId": "TES-2",
      "startDate": "2026-12-05T00:00:00Z",
      "dueDate": "2026-12-09T00:00:00Z"
    }
  }
}
```

Clear the start date and keep the due date:

```graphql
mutation {
  updateTask(input: { taskId: "01a18766-8315-7c9c-90fd-5657de973481", startDate: null }) {
    startDate
    dueDate
  }
}
```

```json
{ "data": { "updateTask": { "startDate": null, "dueDate": "2026-12-09T00:00:00Z" } } }
```

A due day before the start day is refused, and nothing is saved:

```graphql
mutation {
  updateTask(input: { taskId: "01a18766-8315-7c9c-90fd-5657de973481", startDate: "2026-12-09T00:00:00Z", dueDate: "2026-12-02T00:00:00Z" }) {
    id
  }
}
```

```json
{
  "errors": [
    {
      "message": "The due date cannot be before the start date.",
      "path": ["updateTask"],
      "extensions": { "code": "BAD_USER_INPUT" }
    }
  ],
  "data": null
}
```

## Who can change dates

The same people who can edit a task: `WRITER`s and the `OWNER` of the project. A `READER` gets `AUTH_NOT_AUTHORIZED`, and someone outside the project gets `NOT_FOUND`. See [Project access](README.md#project-access).

## Dates saved before this rule

Dates that were saved with a time of day were moved to midnight UTC of their UTC day by the migration `NormalizeTaskDatesToDays`. From then on, every saved date is a day.
