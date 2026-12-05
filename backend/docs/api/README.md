# GraphQL API

The endpoint is `/graphql` (for example http://localhost:8080/graphql with Docker). Open it in a browser to get the Nitro playground, where you can run every example on these pages.

## Operations

| Operation | Kind | Needs a token | What it does |
| --- | --- | --- | --- |
| [`register`](mutations/register.md) | mutation | no | Creates a user account from an email and a password |
| [`login`](mutations/login.md) | mutation | no | Checks an email and password and returns an access token |
| [`logout`](mutations/logout.md) | mutation | yes | Ends the current session, so its token stops working |
| [`me`](queries/me.md) | query | yes | The user the token belongs to |
| [`tasks`](queries/tasks.md) | query | yes | The tasks of a board (or of all your projects), with title search and status, priority and assignee filters |
| [`backlog`](queries/backlog.md) | query | yes | All tasks of a project as one ordered list, in pages, with search and filters |
| [`workload`](queries/workload.md) | query | yes | Each member's open tasks with counts, to compare workloads, and who is above the project's threshold; owner only |
| [`setWorkloadThreshold`](mutations/setWorkloadThreshold.md) | mutation | yes | Saves the number of open tasks (1 to 100) above which the workload flags a member as overloaded; owner only |
| [`schedule`](queries/schedule.md) | query | yes | Every task of a project with its dates, and the dependencies between them, for a timeline (Gantt chart) |
| [`projectSummary`](queries/projectSummary.md) | query | yes | How many of a project's tasks are in each status and what share that is, counted like the board and the backlog, and the forecast finish of its open tasks |
| [`projects`](queries/projects.md) | query | yes | The projects of the logged-in user, with their boards and members: the active ones, or the archived ones with `archived: true` |
| [`createProject`](mutations/createProject.md) | mutation | yes | Creates a project with a default board; the logged-in user becomes its owner |
| [`archiveProject`](mutations/archiveProject.md) | mutation | yes | Takes a project out of active work without deleting anything; members can still read it, nobody can change it; owner only |
| [`restoreProject`](mutations/restoreProject.md) | mutation | yes | Makes an archived project active again, as it was; owner only |
| [`createBoard`](mutations/createBoard.md) | mutation | yes | Adds a board with the default columns to a project; owner only |
| [`createSprint`](mutations/createSprint.md) | mutation | yes | Adds a planned sprint with a name and a number of days (1 to 30) to a board; owner only |
| [`startSprint`](mutations/startSprint.md) | mutation | yes | Starts a planned sprint from today for its days; one active sprint per board; owner only |
| [`closeSprint`](mutations/closeSprint.md) | mutation | yes | Closes the active sprint and saves its finished and unfinished tasks; unfinished ones go back to the backlog; owner only |
| [`deleteSprint`](mutations/deleteSprint.md) | mutation | yes | Deletes a planned or active sprint; all its tasks go back to the backlog; owner only |
| [`addTasksToSprint`](mutations/addTasksToSprint.md) | mutation | yes | Puts backlog tasks into a planned or active sprint (sprint planning); returns the sprint's tasks and story points total |
| [`removeTasksFromSprint`](mutations/removeTasksFromSprint.md) | mutation | yes | Takes tasks out of a planned or active sprint, back to the backlog |
| [`addProjectMember`](mutations/addProjectMember.md) | mutation | yes | Adds an existing account to a project by email, as a reader or writer |
| [`removeProjectMember`](mutations/removeProjectMember.md) | mutation | yes | Removes a reader or writer from a project; the owner can't be removed |
| [`board`](queries/board.md) | query | yes | One board with its columns |
| [`createTask`](mutations/createTask.md) | mutation | yes | Creates a task, or a subtask, in a column of a board |
| [`moveTask`](mutations/moveTask.md) | mutation | yes | Moves a task to another column, which changes its status |
| [`rankTask`](mutations/rankTask.md) | mutation | yes | Changes the place of a task in the project's backlog order |
| [`updateTask`](mutations/updateTask.md) | mutation | yes | Changes a task's title, description, priority, dates and story points; a new day notifies the task's other assignees |
| [`addTaskDependency`](mutations/addTaskDependency.md) | mutation | yes | Says that one task blocks another in the same project, refusing cycles |
| [`assignTask`](mutations/assignTask.md) | mutation | yes | Adds a project member to a task's assignees; a task can have several |
| [`unassignTask`](mutations/unassignTask.md) | mutation | yes | Removes one assignee from a task; the others stay |
| [`deleteSubtask`](mutations/deleteSubtask.md) | mutation | yes | Deletes one subtask after the user confirms; never its parent or anything else |
| [`taskComments`](queries/taskComments.md) | query | yes | The discussion of a task: its comments, oldest first, in pages, each with its author and time |
| [`addTaskComment`](mutations/addTaskComment.md) | mutation | yes | Posts a comment on a task; the server saves the author and the time |
| [`taskHistory`](queries/taskHistory.md) | query | yes | The history of a task, newest first, in pages: who changed which field, when, from what to what; nobody can edit it, and it is kept for 90 days |
| [`notifications`](queries/notifications.md) | query | yes | The logged-in user's own notifications, newest first, in pages: what happened, when, who did it and the task, shown only while they can still open it |

Every type these operations return is described once in [types.md](types.md). How a task's `startDate` and `dueDate` work (days, time zones, the Gantt chart) is in [task-dates.md](task-dates.md). How the forecast finish of a project is calculated from them, and when it is incomplete, is in [forecast.md](forecast.md). Which changes notify which members, and how each member reads their own, is in [notifications.md](notifications.md).

## Authentication

1. Call [`login`](mutations/login.md) with an email and password. It returns an `accessToken` (a JWT).
2. Send that token with every other request, in the `Authorization` header:

   ```
   Authorization: Bearer <accessToken>
   ```

   In Nitro, add it under the request's **Headers**.
3. The token expires after 60 minutes (`expiresAt` in the login response). After that, log in again.
4. To log out, call [`logout`](mutations/logout.md) with the token. It stops working at once; other sessions are not affected.

The token carries the user's id in its `sub` claim and the email in `email`. On the server, a resolver can take a `ClaimsPrincipal` parameter and call `GetUserId()` on it (from `TaskTracker.API.Shared.Auth`).

A request without a valid token to an operation that needs one gets `AUTH_NOT_AUTHENTICATED`. That includes a missing token, an expired one, a logged-out one, and one signed with a different key.

## Project access

Everything about a project, its boards and its tasks is for the project's members only. The user is always the one in the token.

| Kind | Operations | Who can | Everyone else |
| --- | --- | --- | --- |
| Read | [`projects`](queries/projects.md), [`board`](queries/board.md), [`tasks`](queries/tasks.md), [`backlog`](queries/backlog.md), [`schedule`](queries/schedule.md), [`projectSummary`](queries/projectSummary.md), [`taskComments`](queries/taskComments.md), [`taskHistory`](queries/taskHistory.md) | Any member: `READER`, `WRITER` or `OWNER` | `NOT_FOUND` |
| Write | [`createTask`](mutations/createTask.md), [`moveTask`](mutations/moveTask.md), [`updateTask`](mutations/updateTask.md), [`addTaskDependency`](mutations/addTaskDependency.md), [`assignTask`](mutations/assignTask.md), [`unassignTask`](mutations/unassignTask.md), [`rankTask`](mutations/rankTask.md), [`deleteSubtask`](mutations/deleteSubtask.md), [`addTasksToSprint`](mutations/addTasksToSprint.md), [`removeTasksFromSprint`](mutations/removeTasksFromSprint.md), [`addTaskComment`](mutations/addTaskComment.md), [`addProjectMember`](mutations/addProjectMember.md), [`removeProjectMember`](mutations/removeProjectMember.md) | `WRITER`s and the `OWNER` | A `READER` gets `AUTH_NOT_AUTHORIZED`, a non-member `NOT_FOUND` |
| Owner only | [`createBoard`](mutations/createBoard.md), [`createSprint`](mutations/createSprint.md), [`startSprint`](mutations/startSprint.md), [`closeSprint`](mutations/closeSprint.md), [`deleteSprint`](mutations/deleteSprint.md), [`workload`](queries/workload.md), [`setWorkloadThreshold`](mutations/setWorkloadThreshold.md), [`archiveProject`](mutations/archiveProject.md), [`restoreProject`](mutations/restoreProject.md) | The `OWNER` | A `WRITER` or `READER` gets `AUTH_NOT_AUTHORIZED`, a non-member `NOT_FOUND` |

- A non-member gets exactly the same `NOT_FOUND` as for an id that doesn't exist, so nobody can find out which projects, boards or tasks exist by trying ids.
- Fields inside a result (`Project.boards`, `Board.columns`, `Task.assignees`, `Task.blocks`, …) always belong to the same project, so the check on the operation covers them.
- Membership is checked on every request; the token holds no projects or roles. A removed member loses access with their next request, without logging in again. Added back, they get access again with the new role.
- A deleted project is gone for everyone: [`projects`](queries/projects.md) doesn't list it, and its boards and tasks answer `NOT_FOUND`.
- An archived project is read-only for everyone, the owner too: see [Archived projects](#archived-projects).
- How a client opens a project from the [`projects`](queries/projects.md) list: see [Opening a project](queries/projects.md#opening-a-project).
- [`notifications`](queries/notifications.md) isn't about one project: it always lists the notifications of the user in the token. It shows a task, and who changed it, only while that user can still open it. See [Access to the task](queries/notifications.md#access-to-the-task).
- [`createProject`](mutations/createProject.md) is open to every logged-in user, who becomes the owner. [`me`](queries/me.md), [`register`](mutations/register.md), [`login`](mutations/login.md) and [`logout`](mutations/logout.md) aren't about projects.

## Archived projects

The owner can archive a project with [`archiveProject`](mutations/archiveProject.md) and bring it back with [`restoreProject`](mutations/restoreProject.md). Archiving deletes nothing: it takes the project out of active work and makes it read-only until it is restored.

| While a project is archived | What happens |
| --- | --- |
| Lists | [`projects`](queries/projects.md) leaves it out, and `projects(archived: true)` lists it, for every member. [`tasks`](queries/tasks.md) without a `boardId` leaves its tasks out |
| Reading | Works as before, for every member with their role: [`board`](queries/board.md), [`tasks`](queries/tasks.md) with a `boardId`, [`backlog`](queries/backlog.md), [`schedule`](queries/schedule.md), [`projectSummary`](queries/projectSummary.md), [`taskComments`](queries/taskComments.md), [`taskHistory`](queries/taskHistory.md), [`workload`](queries/workload.md) (owner only), and `boards`, `sprints` and `projectMembers` from `projects(archived: true)`. [`notifications`](queries/notifications.md) keep showing its tasks |
| Changing | Refused with `PROJECT_ARCHIVED` for every role, the owner too: [`createTask`](mutations/createTask.md), [`moveTask`](mutations/moveTask.md), [`updateTask`](mutations/updateTask.md), [`rankTask`](mutations/rankTask.md), [`addTaskDependency`](mutations/addTaskDependency.md), [`assignTask`](mutations/assignTask.md), [`unassignTask`](mutations/unassignTask.md), [`deleteSubtask`](mutations/deleteSubtask.md), [`addTaskComment`](mutations/addTaskComment.md), [`createBoard`](mutations/createBoard.md), [`createSprint`](mutations/createSprint.md), [`startSprint`](mutations/startSprint.md), [`closeSprint`](mutations/closeSprint.md), [`deleteSprint`](mutations/deleteSprint.md), [`addTasksToSprint`](mutations/addTasksToSprint.md), [`removeTasksFromSprint`](mutations/removeTasksFromSprint.md), [`addProjectMember`](mutations/addProjectMember.md), [`setWorkloadThreshold`](mutations/setWorkloadThreshold.md) |
| Still allowed | [`restoreProject`](mutations/restoreProject.md) (owner only), and [`removeProjectMember`](mutations/removeProjectMember.md), so someone's access can be taken away without restoring the project |

- **Order of the checks.** A non-member gets `NOT_FOUND`, then a role that can't make the change gets `AUTH_NOT_AUTHORIZED`, then everyone else gets `PROJECT_ARCHIVED`. So an archived project never shows a non-member that it exists, and a `READER` still gets `AUTH_NOT_AUTHORIZED`. A few checks on the input alone come first, for example an empty email in `addProjectMember` or an empty task list in `addTasksToSprint`.
- **Showing it.** Every [`Project`](types.md#project) has `isArchived` and `archivedAt`, so the client can show an "Archived" badge and hide the buttons that change things.
- **At the same moment.** A change that reaches the server while the project is being archived is either saved before the archive, or refused with `PROJECT_ARCHIVED`. Nothing is ever saved into an archived project.
- **Nothing is lost.** Boards, columns, tasks, subtasks, sprints, comments, history, dependencies, assignees and members all stay. After [`restoreProject`](mutations/restoreProject.md), every member who is still in the project gets it back with the same role.

```json
{
  "errors": [
    {
      "message": "Project 'Test Project' is archived, so it can't change. The owner can restore it to make changes again.",
      "path": ["createTask"],
      "extensions": { "code": "PROJECT_ARCHIVED" }
    }
  ],
  "data": null
}
```

## How the schema fits together

Queries are the entry points. From what they return, a request follows fields to related data:

```
me ──► User
projects ─────────► Project ──► boards ──► Board ──► columns ──► Column
                              │                  └──► sprints ──► Sprint ──► tasks, finishedTasks, unfinishedTasks ──► Task
                              └──► sprints ──► Sprint
board(id) ────────────────────────────────► Board ──► columns ──► Column
                                                 └──► sprints ──► Sprint
tasks(boardId, search, where) ──► Task ──► column, status, assignees, blocks, blockedBy
backlog(projectId, search, where, page, pageSize) ──► BacklogPage ──► items ──► Task
workload(projectId) ──► ProjectWorkload ──► members ──► MemberWorkload ──► openTasks ──► Task
schedule(projectId) ──► ProjectSchedule ──► tasks ──► Task
                                       └──► dependencies ──► ScheduleDependency
projectSummary(projectId) ──► ProjectSummary ──► statuses ──► StatusCount
                                            └──► forecast(today) ──► ProjectForecast ──► finishTask, overdueTasks ──► Task
                                                                                    ├──► missingDates ──► ForecastMissingDates ──► task ──► Task
                                                                                    └──► delayedTasks ──► ForecastDelay ──► task, blockedBy ──► Task
taskComments(taskId, page, pageSize) ──► TaskCommentPage ──► items ──► TaskComment ──► author ──► User
taskHistory(taskId, page, pageSize) ──► TaskHistoryPage ──► items ──► TaskHistoryEntry ──► actor ──► User
                                                                                       └──► changes ──► TaskFieldChange ──► assignee ──► User
notifications(page, pageSize) ──► NotificationPage ──► items ──► Notification ──► actor ──► User
                                                                              ├──► task ──► NotificationTask
                                                                              └──► dateChanges ──► NotificationDateChange
```

The `Board` reached through `projects { boards }` and the one from `board(id)` is the same type, so its fields work the same either way.

Related fields (`Task.column`, `Task.assignees`, `Task.blocks`, `Task.blockedBy`, `Project.boards`, `Project.sprints`, `Board.columns`, `Board.sprints`, …) are loaded with DataLoaders: one SQL query for all the items in the response, and only when the request asks for that field.

## Errors

Errors come back in the GraphQL `errors` list, with a code in `extensions.code`. When a request fails, `data` is `null` (or the failed field is `null`).

| Code | Meaning |
| --- | --- |
| `NOT_FOUND` | Something the request points to doesn't exist, or belongs to a project the user isn't a member of. For example a board id, or a column that isn't on the task's board |
| `BAD_USER_INPUT` | The request is understood but breaks a rule, for example an empty title |
| `INVALID_CREDENTIALS` | `login` got a wrong email or password. The message is always the same, so it never says which one was wrong |
| `AUTH_NOT_AUTHENTICATED` | The operation needs a token, and the request has none or an invalid one |
| `AUTH_NOT_AUTHORIZED` | The user is a member of the project, but their role isn't allowed to do this, for example a `READER` creating a task. Also: `projects` with someone else's `userId` |
| `PROJECT_ARCHIVED` | The project is archived, so nothing in it can change until the owner restores it. See [Archived projects](#archived-projects) |
| (none) | The schema refused the request before it ran, for example a required field is missing. The message says which |

```json
{
  "errors": [
    {
      "message": "Board '00000000-0000-0000-0000-000000000001' was not found.",
      "extensions": { "code": "NOT_FOUND" }
    }
  ],
  "data": null
}
```

Each operation page lists the cases and messages for that operation.
