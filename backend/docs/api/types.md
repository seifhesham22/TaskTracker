# Types

Every type the [GraphQL API](README.md) returns, described once. Operation pages link here instead of repeating the fields.

A `!` after a type means it is never `null`. `UUID` is a string like `01a18766-48b5-7fb8-a04c-13e1bf648def`. `DateTime` is ISO 8601 in UTC, for example `2026-11-05T00:00:00Z`. A task's `startDate` and `dueDate` are days, always at midnight UTC: see [Task dates](task-dates.md).

- [Task](#task)
- [TaskDependencyPayload](#taskdependencypayload)
- [DeleteSubtaskPayload](#deletesubtaskpayload)
- [DeleteSprintPayload](#deletesprintpayload)
- [BacklogPage](#backlogpage)
- [TaskComment](#taskcomment)
- [TaskCommentPage](#taskcommentpage)
- [Notification](#notification)
- [NotificationTask](#notificationtask)
- [NotificationDateChange](#notificationdatechange)
- [NotificationPage](#notificationpage)
- [ProjectWorkload](#projectworkload)
- [MemberWorkload](#memberworkload)
- [ProjectSummary](#projectsummary)
- [StatusCount](#statuscount)
- [ProjectForecast](#projectforecast)
- [ForecastDependencyConflict](#forecastdependencyconflict)
- [ProjectSchedule](#projectschedule)
- [ScheduleDependency](#scheduledependency)
- [TaskDto](#taskdto)
- [Board](#board)
- [Column](#column)
- [Sprint](#sprint)
- [Project](#project)
- [ProjectMember](#projectmember)
- [Assignee](#assignee)
- [User](#user)
- [LoginPayload](#loginpayload)
- [Enums](#enums): [ColumnCategory](#columncategory), [TaskPriority](#taskpriority), [ProjectRole](#projectrole), [SprintStatus](#sprintstatus), [NotificationType](#notificationtype), [TaskDateField](#taskdatefield), [ForecastStatus](#forecaststatus), [ForecastIncompleteReason](#forecastincompletereason), [ForecastWarning](#forecastwarning)

## Task

A task on a board. Returned by [`tasks`](queries/tasks.md), [`backlog`](queries/backlog.md) (in `items`), [`moveTask`](mutations/moveTask.md), [`updateTask`](mutations/updateTask.md), [`addTaskDependency`](mutations/addTaskDependency.md), [`deleteSubtask`](mutations/deleteSubtask.md) (the parent), and inside a [`Sprint`](#sprint).

| Field          | Type                 | Notes |
| -------------- | -------------------- | ----- |
| `id`           | `UUID!`              | |
| `number`       | `Int!`               | Number of the task in its project |
| `readableId`   | `String!`            | Project key and number, e.g. `TES-1` |
| `title`        | `String!`            | |
| `description`  | `String`             | `null` when not set. At most 10,000 characters |
| `priority`     | [`TaskPriority`](#taskpriority) | `null` when not set |
| `startDate`    | `DateTime`           | `null` when not set |
| `dueDate`      | `DateTime`           | `null` when not set |
| `storyPoints`  | `Int`                | From 0 to 100. `null` when not estimated. Set with [`updateTask`](mutations/updateTask.md) |
| `boardId`      | `UUID!`              | |
| `columnId`     | `UUID!`              | |
| `position`     | `String!`            | Order of the task inside its column |
| `parentTaskId` | `UUID`               | The parent's id for a subtask, `null` for a task without a parent |
| `sprintId`     | `UUID`               | The [`Sprint`](#sprint) the task is in, `null` for a task in the backlog (in no sprint). Always a sprint of the task's board. Changed with [`addTasksToSprint`](mutations/addTasksToSprint.md) and [`removeTasksFromSprint`](mutations/removeTasksFromSprint.md), and set back to `null` by [`deleteSprint`](mutations/deleteSprint.md). A finished task keeps the id of its closed sprint |
| `status`       | [`ColumnCategory!`](#columncategory) | The category of the task's column |
| `column`       | [`Column!`](#column) | The column the task is in. `status` is the same as `column.category` |
| `assignees`    | [`[Assignee!]!`](#assignee) | Everyone assigned to the task; several people can work on it. An empty list when nobody is assigned. Changed with [`assignTask`](mutations/assignTask.md) and [`unassignTask`](mutations/unassignTask.md) |
| `blocks`       | [`[Task!]!`](#task)  | The tasks this one blocks: they can't be done before it (its dependents). See [`addTaskDependency`](mutations/addTaskDependency.md) |
| `blockedBy`    | [`[Task!]!`](#task)  | The tasks that block this one: they must be done first (its predecessors) |

`status`, `column`, `assignees`, `blocks` and `blockedBy` are loaded with DataLoaders (`status` and `column` share one).

## TaskDependencyPayload

Returned by [`addTaskDependency`](mutations/addTaskDependency.md).

| Field          | Type             | Notes |
| -------------- | ---------------- | ----- |
| `blockingTask` | [`Task!`](#task) | The task that must be done first. Its `blocks` now lists the other task |
| `blockedTask`  | [`Task!`](#task) | The task that waits. Its `blockedBy` now lists the other task |

## DeleteSubtaskPayload

Returned by [`deleteSubtask`](mutations/deleteSubtask.md).

| Field           | Type             | Notes |
| --------------- | ---------------- | ----- |
| `deletedTaskId` | `UUID!`          | The subtask that was deleted. Remove it from the screen |
| `parentTask`    | [`Task!`](#task) | Its parent, which is not deleted or changed |

## DeleteSprintPayload

Returned by [`deleteSprint`](mutations/deleteSprint.md).

| Field                 | Type                | Notes |
| --------------------- | ------------------- | ----- |
| `deletedSprintId`     | `UUID!`             | The sprint that was deleted. Remove it from the screen |
| `tasksMovedToBacklog` | [`[Task!]!`](#task) | The tasks that were in it, in backlog order, now with `sprintId: null`. Empty when the sprint had no tasks |

## BacklogPage

One page of a project's tasks. Returned by [`backlog`](queries/backlog.md).

| Field             | Type                 | Notes |
| ----------------- | -------------------- | ----- |
| `items`           | [`[Task!]!`](#task)  | The tasks of this page, in backlog order. Empty after the last page |
| `totalCount`      | `Int!`               | All the tasks that match the search and the filters, on every page |
| `page`            | `Int!`               | The page that was asked for, from 1 |
| `pageSize`        | `Int!`               | The page size that was asked for |
| `totalPages`      | `Int!`               | `0` when nothing matches |
| `hasNextPage`     | `Boolean!`           | `page < totalPages` |
| `hasPreviousPage` | `Boolean!`           | `page > 1` |

## TaskComment

One comment in a task's discussion. Returned by [`addTaskComment`](mutations/addTaskComment.md) and inside a [`TaskCommentPage`](#taskcommentpage).

| Field       | Type              | Notes |
| ----------- | ----------------- | ----- |
| `id`        | `UUID!`           | |
| `taskId`    | `UUID!`           | The task the comment is on |
| `body`      | `String!`         | The text, as written, without the spaces around it. Line breaks inside are kept. 1 to 10,000 characters |
| `createdAt` | `DateTime!`       | When it was posted, from the server's clock, in UTC with the time of day (not a day like a task's dates) |
| `author`    | [`User!`](#user)  | Who posted it: the user whose token was used. Still shown after they leave the project |

## TaskCommentPage

One page of a task's comments. Returned by [`taskComments`](queries/taskComments.md).

| Field             | Type                               | Notes |
| ----------------- | ---------------------------------- | ----- |
| `items`           | [`[TaskComment!]!`](#taskcomment)  | The comments of this page, oldest first. Empty after the last page |
| `totalCount`      | `Int!`                             | All the comments of the task, on every page |
| `page`            | `Int!`                             | The page that was asked for, from 1 |
| `pageSize`        | `Int!`                             | The page size that was asked for |
| `totalPages`      | `Int!`                             | `0` when the task has no comments |
| `hasNextPage`     | `Boolean!`                         | `page < totalPages` |
| `hasPreviousPage` | `Boolean!`                         | `page > 1` |

## TaskHistoryEntry

One saved change of a task, in its history. Returned inside a [`TaskHistoryPage`](#taskhistorypage). Entries can't be changed, and are deleted automatically after 90 days.

| Field       | Type                                          | Notes |
| ----------- | --------------------------------------------- | ----- |
| `id`        | `UUID!`                                       | |
| `taskId`    | `UUID!`                                       | The task that was changed |
| `createdAt` | `DateTime!`                                   | When the change was saved, from the server's clock, in UTC with the time of day |
| `actor`     | [`User`](#user)                               | Who made the change. Still shown after they leave the project. `null` when that account was deleted |
| `changes`   | [`[TaskFieldChange!]!`](#taskfieldchange)     | What the change did: one item for each field, in the order of [`TaskHistoryField`](#taskhistoryfield). Never empty |

## TaskFieldChange

One field changed by a [`TaskHistoryEntry`](#taskhistoryentry).

| Field      | Type                                         | Notes |
| ---------- | -------------------------------------------- | ----- |
| `field`    | [`TaskHistoryField!`](#taskhistoryfield)     | Which field changed |
| `oldValue` | `String`                                     | The value before, as text. `null` when it wasn't set, and always for an assignee change |
| `newValue` | `String`                                     | The value after, as text. `null` when it was cleared, and always for an assignee change |
| `assignee` | [`User`](#user)                              | For `ASSIGNEE_ADDED` and `ASSIGNEE_REMOVED`: the member who was assigned or unassigned. `null` for every other field, and when that account was deleted |

How each field's value is written: see [What is recorded](queries/taskHistory.md#what-is-recorded).

## TaskHistoryPage

One page of a task's history. Returned by [`taskHistory`](queries/taskHistory.md).

| Field             | Type                                        | Notes |
| ----------------- | ------------------------------------------- | ----- |
| `items`           | [`[TaskHistoryEntry!]!`](#taskhistoryentry) | The entries of this page, newest first. Empty after the last page |
| `totalCount`      | `Int!`                                      | All the entries of the task, on every page |
| `page`            | `Int!`                                      | The page that was asked for, from 1 |
| `pageSize`        | `Int!`                                      | The page size that was asked for |
| `totalPages`      | `Int!`                                      | `0` when the task was never changed |
| `hasNextPage`     | `Boolean!`                                  | `page < totalPages` |
| `hasPreviousPage` | `Boolean!`                                  | `page > 1` |

## Notification

One entry in the user's inbox. Returned inside a [`NotificationPage`](#notificationpage).

| Field       | Type                                        | Notes |
| ----------- | ------------------------------------------- | ----- |
| `id`        | `UUID!`                                     | |
| `type`      | [`NotificationType!`](#notificationtype)    | What happened |
| `createdAt` | `DateTime!`                                 | When it happened, from the server's clock, in UTC with the time of day |
| `actor`     | [`User`](#user)                             | Who made the change. `null` when the user isn't a member of the project any more, the project was deleted, or that account was deleted |
| `task`      | [`NotificationTask`](#notificationtask)     | The task it is about, as it is now. `null` when the user can't open it any more: see [Access to the task](queries/notifications.md#access-to-the-task) |
| `dateChanges` | [`[NotificationDateChange!]!`](#notificationdatechange) | For `TASK_DATES_CHANGED`: the dates the edit changed, `START_DATE` first. Empty for every other type, and whenever `task` is `null` |

## NotificationTask

The task a [`Notification`](#notification) is about, with what the app needs to show it and open it.

| Field        | Type      | Notes |
| ------------ | --------- | ----- |
| `id`         | `UUID!`   | |
| `readableId` | `String!` | Like `TES-4` |
| `title`      | `String!` | The current title |
| `projectId`  | `UUID!`   | The project of the task |
| `projectName` | `String!` | The name of that project, as it is now |
| `boardId`    | `UUID!`   | The board the task is on |

## NotificationDateChange

One date changed by an edit, inside a [`Notification`](#notification) of type `TASK_DATES_CHANGED`.

| Field     | Type                               | Notes |
| --------- | ---------------------------------- | ----- |
| `field`   | [`TaskDateField!`](#taskdatefield) | Which date changed |
| `oldDate` | `DateTime`                         | The day before the edit. `null` when the date wasn't set: show "Not set" |
| `newDate` | `DateTime`                         | The day after the edit. `null` when the edit cleared it: show "Not set" |

Both are days at midnight UTC, read like a task's dates: see [Task dates](task-dates.md#reading-a-date). They are never the same day, and they are the days of that edit, not the task's dates now.

## NotificationPage

One page of the user's notifications. Returned by [`notifications`](queries/notifications.md).

| Field             | Type                                  | Notes |
| ----------------- | ------------------------------------- | ----- |
| `items`           | [`[Notification!]!`](#notification)  | The notifications of this page, newest first. Empty after the last page |
| `totalCount`      | `Int!`                                | All the notifications of the user, on every page, also those that show no task |
| `page`            | `Int!`                                | The page that was asked for, from 1 |
| `pageSize`        | `Int!`                                | The page size that was asked for |
| `totalPages`      | `Int!`                                | `0` when the user has no notifications |
| `hasNextPage`     | `Boolean!`                            | `page < totalPages` |
| `hasPreviousPage` | `Boolean!`                            | `page > 1` |

## ProjectWorkload

Returned by [`workload`](queries/workload.md) and [`setWorkloadThreshold`](mutations/setWorkloadThreshold.md).

| Field               | Type                                    | Notes |
| ------------------- | --------------------------------------- | ----- |
| `members`           | [`[MemberWorkload!]!`](#memberworkload) | Every member of the project, the most open tasks first |
| `unassigned`        | [`[Task!]!`](#task)                     | Open tasks no member is assigned to |
| `averageOpenTasks`  | `Float!`                                | Open tasks per member on average, rounded to 2 decimals. `0` when nothing is open |
| `workloadThreshold` | `Int!`                                  | The project's threshold, 1 to 100 (5 until the owner changes it). A member is overloaded with more open tasks than this |

## MemberWorkload

One member in [`ProjectWorkload`](#projectworkload).

| Field           | Type                           | Notes |
| --------------- | ------------------------------ | ----- |
| `userId`        | `UUID!`                        | |
| `userName`      | `String!`                      | |
| `role`          | [`ProjectRole!`](#projectrole) | |
| `openTaskCount` | `Int!`                         | Tasks in `BACKLOG`, `TO_DO` or `IN_PROGRESS` assigned to this member |
| `isOverloaded`  | `Boolean!`                     | `true` when `openTaskCount` is strictly above the project's `workloadThreshold`, `false` at it or below it |
| `openTasks`     | [`[Task!]!`](#task)            | Those tasks, in backlog order |

## ProjectSummary

Returned by [`projectSummary`](queries/projectSummary.md): how a project's tasks are spread over the statuses, and its forecast. What counts is explained on that page.

| Field          | Type                                  | Notes |
| -------------- | ------------------------------------- | ----- |
| `projectId`    | `UUID!`                               | |
| `totalCount`   | `Int!`                                | Tasks counted, subtasks included. The same as `backlog`'s `totalCount` without search or filters |
| `subtaskCount` | `Int!`                                | How many of those tasks are subtasks |
| `statuses`     | [`[StatusCount!]!`](#statuscount)     | Always all five statuses, in [`ColumnCategory`](#columncategory) order, also the ones with `0` |
| `forecast`     | [`ProjectForecast!`](#projectforecast) | The planned finish estimate: the latest saved due date of the remaining tasks, or why there is none. Argument `today: DateTime`: the viewer's local day, used only for the overdue flags; the server's UTC day when left out. Calculated only when asked for. See [Forecast](forecast.md) |

## StatusCount

One status in [`ProjectSummary`](#projectsummary).

| Field          | Type                                 | Notes |
| -------------- | ------------------------------------ | ----- |
| `status`       | [`ColumnCategory!`](#columncategory) | |
| `count`        | `Int!`                               | Tasks whose column has this category, subtasks included |
| `subtaskCount` | `Int!`                               | How many of `count` are subtasks |
| `percent`      | `Float!`                             | `count` as a share of `totalCount`, from 0 to 100, rounded to 2 decimals. `0` when the project has no tasks |

## ProjectForecast

The `forecast` of a [`ProjectSummary`](#projectsummary): the planned finish estimate of the project's remaining tasks (`BACKLOG`, `TO_DO` and `IN_PROGRESS`), from their saved due dates. How it works: see [Forecast](forecast.md).

| Field                 | Type                                                            | Notes |
| --------------------- | --------------------------------------------------------------- | ----- |
| `status`              | [`ForecastStatus!`](#forecaststatus)                            | Whether there is an estimate |
| `plannedFinishDate`   | `DateTime`                                                      | The latest saved `dueDate` of the remaining tasks. An estimate from saved dates, not a prediction or a promise. `null` unless `status` is `CALCULATED` |
| `finishTask`          | [`Task`](#task)                                                 | The remaining task due on `plannedFinishDate`; the first in backlog order when several are. `null` when `plannedFinishDate` is |
| `remainingTaskCount`  | `Int!`                                                          | Tasks in `BACKLOG`, `TO_DO` or `IN_PROGRESS`, subtasks included |
| `incompleteReason`    | [`ForecastIncompleteReason`](#forecastincompletereason)         | `MISSING_DUE_DATE` when `status` is `INCOMPLETE`, otherwise `null` |
| `warnings`            | [`[ForecastWarning!]!`](#forecastwarning)                       | What needs attention, in [`ForecastWarning`](#forecastwarning) order. Empty when nothing does |
| `missingDueDateCount` | `Int!`                                                          | How many remaining tasks have no `dueDate` |
| `missingDueDateTasks` | [`[Task!]!`](#task)                                             | Those tasks, in backlog order. Not empty exactly when `status` is `INCOMPLETE` |
| `overdueCount`        | `Int!`                                                          | How many remaining tasks are overdue |
| `overdueTasks`        | [`[Task!]!`](#task)                                             | Remaining tasks whose `dueDate` is before `today`, in backlog order. Flagged only: their dates aren't moved |
| `dependencyConflicts` | [`[ForecastDependencyConflict!]!`](#forecastdependencyconflict) | Dependencies between remaining tasks where the blocked task starts on or before the day its blocking task is due. Warnings only |

## ForecastDependencyConflict

One dependency in a [`ProjectForecast`](#projectforecast) whose saved dates overlap. Nothing is moved: both tasks keep their dates.

| Field          | Type             | Notes |
| -------------- | ---------------- | ----- |
| `blockingTask` | [`Task!`](#task) | The task that must be done first, with its saved `dueDate` |
| `blockedTask`  | [`Task!`](#task) | The task that waits for it, with its saved `startDate`, which is on or before `blockingTask.dueDate` |
| `overlapDays`  | `Int!`           | The days the blocked task is planned on or before `blockingTask.dueDate`, both days included: from `blockedTask.startDate` to the earlier of `blockingTask.dueDate` and `blockedTask.dueDate` (to `blockingTask.dueDate` when the blocked task has no due date). At least 1 |

## ProjectSchedule

Returned by [`schedule`](queries/schedule.md): what a timeline (Gantt chart) of the project needs.

| Field          | Type                                            | Notes |
| -------------- | ----------------------------------------------- | ----- |
| `projectId`    | `UUID!`                                         | |
| `tasks`        | [`[Task!]!`](#task)                             | Every task of the project, with or without dates, in backlog order. Deleted tasks and tasks on deleted boards are left out |
| `dependencies` | [`[ScheduleDependency!]!`](#scheduledependency) | Every dependency between those tasks, once |

## ScheduleDependency

One arrow in a [`ProjectSchedule`](#projectschedule). Both tasks are always in the schedule's `tasks`.

| Field            | Type    | Notes |
| ---------------- | ------- | ----- |
| `blockingTaskId` | `UUID!` | The task that must be done first |
| `blockedTaskId`  | `UUID!` | The task that waits for it |

## TaskDto

The task as returned by [`createTask`](mutations/createTask.md). It is a flat shape: related data comes as ids and names instead of nested objects.

| Field          | Type                 | Notes |
| -------------- | -------------------- | ----- |
| `id`           | `UUID!`              | |
| `readableId`   | `String!`            | e.g. `TES-2` |
| `number`       | `Int!`               | |
| `boardId`      | `UUID!`              | |
| `title`        | `String!`            | |
| `description`  | `String`             | `null` when not set. At most 10,000 characters |
| `status`       | [`ColumnCategory!`](#columncategory) | |
| `columnId`     | `UUID!`              | |
| `columnName`   | `String!`            | |
| `priority`     | [`TaskPriority`](#taskpriority) | `null` when not set |
| `assigneeIds`  | `[UUID!]!`           | An empty list when nobody is assigned |
| `dueDate`      | `DateTime`           | `null` when not set |
| `createdAt`    | `DateTime!`          | |
| `parentTaskId` | `UUID`               | `null` for a task without a parent |
| `startDate`    | `DateTime`           | `null` when not set |

## Board

Returned by [`board`](queries/board.md) and [`createBoard`](mutations/createBoard.md), and by `Project.boards` in [`projects`](queries/projects.md).

| Field       | Type                   | Notes |
| ----------- | ---------------------- | ----- |
| `id`        | `UUID!`                | |
| `projectId` | `UUID!`                | |
| `name`      | `String!`              | Unique in its project, in any case |
| `columns`   | [`[Column!]!`](#column) | In board order. An empty list when the board has no columns |
| `sprints`   | [`[Sprint!]!`](#sprint) | The board's sprints: the started ones (active and closed) by start day, then the planned ones in the order they were created. An empty list when it has none. See [`createSprint`](mutations/createSprint.md) |

`columns` and `sprints` are loaded with DataLoaders.

## Column

A column of a board. Its category is the status of every task in it.

| Field      | Type                 | Notes |
| ---------- | -------------------- | ----- |
| `id`       | `UUID!`              | |
| `name`     | `String!`            | e.g. "In progress" |
| `position` | `String!`            | Order of the column on its board |
| `category` | [`ColumnCategory!`](#columncategory) | The status the column stands for |

## Sprint

A period of work on a board: planned first, then started, then closed (see [A sprint's life](mutations/addTasksToSprint.md#a-sprints-life)). Returned by [`createSprint`](mutations/createSprint.md), [`startSprint`](mutations/startSprint.md), [`addTasksToSprint`](mutations/addTasksToSprint.md), [`removeTasksFromSprint`](mutations/removeTasksFromSprint.md) and [`closeSprint`](mutations/closeSprint.md), and by `Board.sprints` (in [`board`](queries/board.md) and `projects { boards }`) and `Project.sprints` in [`projects`](queries/projects.md).

| Field             | Type                 | Notes |
| ----------------- | -------------------- | ----- |
| `id`              | `UUID!`              | |
| `projectId`       | `UUID!`              | |
| `boardId`         | `UUID!`              | The board the sprint belongs to. Only that board's tasks can be in it |
| `name`            | `String!`            | Unique on its board, in any case |
| `durationDays`    | `Int!`               | How many days the sprint lasts, 1 to 30 (7 = one week, 14 = two weeks). Set by [`createSprint`](mutations/createSprint.md) |
| `startDate`       | `DateTime`           | The first day, at midnight UTC: the day it was started with [`startSprint`](mutations/startSprint.md). `null` while it is planned. See [Task dates](task-dates.md): sprint dates are days in the same way |
| `endDate`         | `DateTime`           | The last day, at midnight UTC: `startDate` plus `durationDays`, counting both days. `null` while it is planned |
| `status`          | [`SprintStatus!`](#sprintstatus) | `PLANNED` when created, `ACTIVE` after [`startSprint`](mutations/startSprint.md), `CLOSED` after [`closeSprint`](mutations/closeSprint.md) |
| `closedAt`        | `DateTime`           | When it was closed. `null` until then |
| `tasks`           | [`[Task!]!`](#task)  | The tasks in the sprint now (their `sprintId` is this sprint), in backlog order. For a closed sprint, the finished tasks that are still in it |
| `totalStoryPoints` | `Int!`              | The sum of the `storyPoints` of `tasks`, from the saved story points; a task without story points counts as 0. See [Story points total](mutations/addTasksToSprint.md#story-points-total) |
| `finishedTasks`   | [`[Task!]!`](#task)  | The tasks that were done when the sprint was closed, in backlog order. Empty until it is closed |
| `unfinishedTasks` | [`[Task!]!`](#task)  | The tasks that weren't done when the sprint was closed; they left the sprint. Empty until it is closed |

`finishedTasks` and `unfinishedTasks` are what was saved when the sprint was closed: they don't change when those tasks change later. Their `Task` fields (`status`, `title`, …) are the tasks as they are now. Deleted tasks are left out. Both are loaded with one DataLoader.

`tasks` and `totalStoryPoints` share another DataLoader: one SQL query for all the sprints in the response, and only when the request asks for one of them.

## Project

Returned by [`projects`](queries/projects.md), [`createProject`](mutations/createProject.md), [`archiveProject`](mutations/archiveProject.md) and [`restoreProject`](mutations/restoreProject.md).

| Field            | Type                              | Notes |
| ---------------- | --------------------------------- | ----- |
| `id`             | `UUID!`                           | |
| `key`            | `String!`                         | e.g. `TES`. The start of every task's `readableId` |
| `name`           | `String!`                         | |
| `description`    | `String`                          | `null` when not set |
| `role`           | [`ProjectRole!`](#projectrole)    | The role of the user the projects were asked for. Always `OWNER` from `createProject`, `archiveProject` and `restoreProject` |
| `isArchived`     | `Boolean!`                        | `true` while the project is archived: members can read it, nobody can change it. See [Archived projects](README.md#archived-projects) |
| `archivedAt`     | `DateTime`                        | When the project was archived. `null` when it isn't archived |
| `boards`         | [`[Board!]!`](#board)             | In board order. Deleted boards are left out |
| `sprints`        | [`[Sprint!]!`](#sprint)           | Every sprint of every board: the started ones (active and closed) by `startDate`, then the planned ones in the order they were created. An empty list when the project has no sprints |
| `projectMembers` | [`[ProjectMember!]!`](#projectmember) | Sorted by user name |

`boards`, `sprints` and `projectMembers` are loaded with DataLoaders.

## ProjectMember

A member of a project. Returned inside [`Project`](#project), and by [`addProjectMember`](mutations/addProjectMember.md) and [`removeProjectMember`](mutations/removeProjectMember.md).

| Field       | Type                           | Notes |
| ----------- | ------------------------------ | ----- |
| `projectId` | `UUID!`                        | |
| `userId`    | `UUID!`                        | |
| `userName`  | `String!`                      | |
| `role`      | [`ProjectRole!`](#projectrole) | |
| `joinedAt`  | `DateTime!`                    | |

## Assignee

| Field      | Type     | Notes |
| ---------- | -------- | ----- |
| `id`       | `UUID!`  | The user's id |
| `userName` | `String` | |

## User

A user account. Returned by [`register`](mutations/register.md), [`me`](queries/me.md), inside [`LoginPayload`](#loginpayload), as the `author` of a [`TaskComment`](#taskcomment), as the `actor` of a [`Notification`](#notification) or a [`TaskHistoryEntry`](#taskhistoryentry), and as the `assignee` of a [`TaskFieldChange`](#taskfieldchange). It has no password field of any kind.

| Field   | Type      | Notes |
| ------- | --------- | ----- |
| `id`    | `UUID!`   | |
| `email` | `String!` | Also the account's user name |

## LoginPayload

Returned by [`login`](mutations/login.md).

| Field         | Type                | Notes |
| ------------- | ------------------- | ----- |
| `accessToken` | `String!`           | A JWT. Send it as `Authorization: Bearer <accessToken>` |
| `tokenType`   | `String!`           | Always `Bearer` |
| `expiresAt`   | `DateTime!`         | When the token stops working (60 minutes after login) |
| `user`        | [`User!`](#user)    | The user who logged in |

## Enums

### ColumnCategory

`BACKLOG`, `TO_DO`, `IN_PROGRESS`, `DONE`, `CANCELLED`

### TaskPriority

`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`

### NotificationType

`TASK_ASSIGNED`, `TASK_UNASSIGNED`, `BLOCKING_TASK_DONE`, `BLOCKING_TASK_REOPENED`, `TASK_DATES_CHANGED`. Which change makes each one, and who gets it: see [What notifies whom](notifications.md#what-notifies-whom).

### TaskDateField

`START_DATE`, `DUE_DATE`: a task's `startDate` and `dueDate`.

### TaskHistoryField

`TITLE`, `DESCRIPTION`, `PRIORITY`, `STATUS`, `START_DATE`, `DUE_DATE`, `STORY_POINTS`, `ASSIGNEE_ADDED`, `ASSIGNEE_REMOVED`: what a [`TaskFieldChange`](#taskfieldchange) changed. Which change records each one: see [What is recorded](queries/taskHistory.md#what-is-recorded).

### ForecastStatus

`CALCULATED`, `INCOMPLETE`, `NO_REMAINING_WORK`: whether a [`ProjectForecast`](#projectforecast) has a planned finish date. See [Status](forecast.md#status).

### ForecastIncompleteReason

`MISSING_DUE_DATE`: why a [`ProjectForecast`](#projectforecast) is `INCOMPLETE`. A remaining task has no `dueDate`; `missingDueDateTasks` lists them.

### ForecastWarning

`PLANNED_FINISH_IN_PAST`, `OVERDUE_TASKS`, `DEPENDENCY_CONFLICTS`: what in a [`ProjectForecast`](#projectforecast) needs attention. See [Warnings](forecast.md#warnings).

### SprintStatus

`PLANNED`, `ACTIVE`, `CLOSED`

| Status    | Means | Tasks can be added and removed |
| --------- | ----- | ------------------------------ |
| `PLANNED` | Created, not started yet. No dates | Yes |
| `ACTIVE`  | Started: it runs from `startDate` to `endDate`. A board has at most one | Yes |
| `CLOSED`  | Ended with [`closeSprint`](mutations/closeSprint.md). It never changes again | No |

### ProjectRole

`READER`, `WRITER`, `OWNER`

| Role     | Who | Can do |
| -------- | --- | ------ |
| `OWNER`  | Exactly one per project: the user who created it. Can't be removed | Everything a writer can |
| `WRITER` | Added with [`addProjectMember`](mutations/addProjectMember.md) | Manage members (readers and writers), add task dependencies, read the project |
| `READER` | Added with [`addProjectMember`](mutations/addProjectMember.md) | Read the project, for example its [`backlog`](queries/backlog.md) |
