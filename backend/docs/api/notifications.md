# Notifications

Some changes to tasks notify the members they affect: being assigned to a task or taken off it, a task that blocks theirs being done or reopened, and the dates of their task being changed. This page says which changes notify whom. There is no email or push: notifications are saved, and each member reads their own with [`notifications`](queries/notifications.md).

The server creates every notification by itself while it saves the change. The apps never create them.

[Back to the API index](README.md)

## What notifies whom

| Event | `type` | Made by | Who is notified | The event is about |
| ----- | ------ | ------- | --------------- | ------------------ |
| A member is assigned to a task | `TASK_ASSIGNED` | [`assignTask`](mutations/assignTask.md), and [`createTask`](mutations/createTask.md) with an `assigneeId` | The member who was assigned | That task |
| A member is taken off a task | `TASK_UNASSIGNED` | [`unassignTask`](mutations/unassignTask.md) | The member who was taken off | That task |
| A task that blocks others is done | `BLOCKING_TASK_DONE` | [`moveTask`](mutations/moveTask.md) into a `DONE` column | The assignees of the open tasks it blocks | The blocking task |
| A done task that blocks others is reopened | `BLOCKING_TASK_REOPENED` | [`moveTask`](mutations/moveTask.md) out of a `DONE` column, into any other column | The assignees of the open tasks it blocks | The blocking task |
| The start or due day of a task is set, changed or cleared | `TASK_DATES_CHANGED` | [`updateTask`](mutations/updateTask.md) with a `startDate` or `dueDate` on another day | The assignees of that task | That task, with the old and new days |

Every event also saves the project, the time, and who made the change.

## Rules

- **Never about your own change.** Nobody is notified about something they did themselves, for example assigning themselves, or finishing a blocking task that also blocks their own task.
- **Only current members.** Someone who left the project is not notified any more, even if they are still an assignee of a task.
- **Once per person per event.** A member who is an assignee of several tasks blocked by the same task gets one notification when it is done, not one per task. The database refuses a second notification for the same person and event.
- **Several assignees.** Assigning or taking off one member notifies only that member, not the other assignees of the task.
- **Only real changes.** Assigning someone who is already assigned, taking off someone who isn't assigned, or moving a task to the column it is already in changes nothing and notifies nobody. Sending the same change twice at the same moment notifies once.
- **Each real change counts.** Assigned, taken off and assigned again are three changes, so the member gets three notifications.
- **Saved with the change, or not at all.** A notification is saved in the same step as the change. A refused change (for example a `READER` trying to assign, or a blocked task that can't be started) or a change that fails while saving leaves no notification, and a notification that fails to save keeps the change from being saved.

## Blocking tasks

A task blocks another one until it is **done** (see [`addTaskDependency`](mutations/addTaskDependency.md) and [`moveTask`](mutations/moveTask.md)). So only these status changes of a blocking task notify:

| Change of the blocking task | Notifies | Why |
| --------------------------- | -------- | --- |
| Into a `DONE` column | `BLOCKING_TASK_DONE` | It no longer blocks. The blocked task can be started if nothing else blocks it |
| From `DONE` into any other column, also `CANCELLED` | `BLOCKING_TASK_REOPENED` | It blocks again: a cancelled task still blocks |
| Between `BACKLOG`, `TO_DO`, `IN_PROGRESS` and `CANCELLED` | nothing | It was blocking before and still is |

- Only the assignees of blocked tasks that are still **open** (`BACKLOG`, `TO_DO` or `IN_PROGRESS`) are notified. Blocked tasks that are done, cancelled, deleted or on a deleted board are skipped.
- `BLOCKING_TASK_DONE` doesn't mean the blocked task can be started: another unfinished task may still block it. [`moveTask`](mutations/moveTask.md) says so if someone tries.

## Date changes

[`updateTask`](mutations/updateTask.md) notifies the assignees of a task when it changes the task's saved `startDate` or `dueDate`. Dates are saved as days (see [Task dates](task-dates.md)), so only the saved day counts:

| Edit of a date | Notifies | Recorded as |
| -------------- | -------- | ----------- |
| Set where there was none | yes | From not set to the new day |
| Moved to another day | yes | From the old day to the new day |
| Cleared (sent as `null`) | yes | From the old day to not set |
| The same day sent again, also with another time or offset (`2026-12-05T18:00:00-05:00` when December 5 is saved) | no | |
| Left out | no | |

- **Both dates in one edit make one notification** with both changes. When both are sent but only one changes, only that one is recorded.
- **Each saved edit is a notification of its own.** Moving the due day to the 6th and later back to the 5th makes two, each with the day it replaced.
- **The day it replaced is always the real one.** Two date edits of the same task at the same moment are saved one after the other: the second records the day the first one saved. The same edit sent twice is recorded once: the second finds the day already saved and changes nothing.
- **Only the assignees of the edited task**, while they are members of the project, and never the member who made the edit. The assignees of its subtasks, its parent and the tasks it blocks are not notified: their dates don't change.
- **Nothing moves by itself.** Changing one task's dates never changes the dates of another task, so there are no automatic date notifications.
- Creating a task with dates doesn't notify about the dates. Its assignee only gets `TASK_ASSIGNED`.
- An edit that is refused (a due day before the start day, a `READER`, someone outside the project) or fails while saving notifies nobody and saves nothing.

## Not notified

- Changes to a task's title, description, priority or story points, comments, sprint planning and ranking.
- Deleting a subtask, adding a dependency, or adding and removing project members.
- Creating a task without an assignee, or for yourself.
- The dates a task gets when it is created.

## Reading notifications

Each member reads only their own, with [`notifications`](queries/notifications.md): newest first, in pages, each with its `type`, its time, who made the change (`actor`) and the task it is about (`task`).

- Access is checked when the notifications are read, not when they were saved. A member who leaves the project keeps their notifications, but without the task and without who made the change. See [Access to the task](queries/notifications.md#access-to-the-task).
- A deleted task, or a task on a deleted board, shows no `task` either.
- `task` has the ids the app needs to open the task: see [Opening the task](queries/notifications.md#opening-the-task).
- A `TASK_DATES_CHANGED` notification lists its old and new days in `dateChanges`. They are hidden when `task` is. See [Date changes](queries/notifications.md#date-changes).
