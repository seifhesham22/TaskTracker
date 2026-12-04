# Backend

ASP.NET Core (.NET 10) API for TaskTracker, using PostgreSQL and EF Core.

## Run

The easiest way is Docker, from the repo root (see the [root README](../README.md)):

```bash
docker compose up --build
```

With Docker, everything works without any setup, including the key that signs login tokens. To use your own values, copy `.env.example` to `.env` in the repo root and change them.

Without Docker, set your local PostgreSQL connection string and a token signing key (at least 32 characters) once, then run the API:

```bash
dotnet user-secrets set "ConnectionStrings:DefaultConnection" "Host=localhost;Port=5432;Database=tasktracker;Username=postgres;Password=<your-password>" --project backend/TaskTracker.API
dotnet user-secrets set "Jwt:Key" "local-development-jwt-signing-key-change-me-0123456789" --project backend/TaskTracker.API
dotnet run --project backend/TaskTracker.API
```

The API refuses to start without a `Jwt:Key`, so a missing key shows up right away instead of as failed logins. On a real server, set it as the `Jwt__Key` environment variable, with a long random value that is never committed.

## Migrations

Migrations are applied automatically when the API starts in Development. To apply or roll them back by hand:

| Action                                 | Package Manager Console                  | CLI (`dotnet tool install --global dotnet-ef`)                                       |
| -------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------ |
| Apply all migrations                   | `Update-Database`                        | `dotnet ef database update --project backend/TaskTracker.API`                        |
| Roll back to before the project tables | `Update-Database 20261024103535_Initial` | `dotnet ef database update 20261024103535_Initial --project backend/TaskTracker.API` |

Starting the API applies the migrations again, so check a rollback **before** you start the API.

## Seed data

The seed runs automatically on API startup in **Development only**, right after the migrations. It is safe to run again: anything that already exists is skipped, so nothing is duplicated.

It creates:

- Roles `Admin` and `Member`
- Five users, all with password `Dev@123456`:
  - `admin@local.test` (Admin)
  - `user1@local.test`, `user2@local.test`, `user3@local.test`, `user4@local.test` (Member)
- One project, **Test Project** (key `TES`), with all five users as members
- One board, **Test Board**, in that project, with four columns: Backlog, To do, In progress, Done

**To run the seed:** start the API in Development (`docker compose up --build`, `dotnet run`, or F5 in Visual Studio).

**To start from an empty database:** with Docker, run `docker compose down -v`, then `docker compose up --build`.

**To check the result** (Docker database: `localhost:5433`, user / password `tasktracker`):

```sql
SELECT COUNT(*) FROM projects;         -- 1
SELECT COUNT(*) FROM project_members;  -- 5
SELECT COUNT(*) FROM boards;           -- 1
SELECT COUNT(*) FROM board_columns;    -- 4
```

## GraphQL API

The endpoint is `/graphql` (for example http://localhost:8080/graphql with Docker). Open it in a browser to get the Nitro playground.

Every query and mutation has its own page in [docs/api](docs/api/README.md):

| Operation | Kind | What it does |
| --- | --- | --- |
| [`tasks`](docs/api/queries/tasks.md) | query | The tasks of a board (or of all your projects), with title search and status, priority and assignee filters |
| [`backlog`](docs/api/queries/backlog.md) | query | All tasks of a project as one ordered list, in pages, with search and filters |
| [`workload`](docs/api/queries/workload.md) | query | Each member's open tasks with counts, to compare workloads, and who is above the project's threshold; owner only |
| [`setWorkloadThreshold`](docs/api/mutations/setWorkloadThreshold.md) | mutation | Saves the number of open tasks (1 to 100) above which the workload flags a member as overloaded; owner only |
| [`projectSummary`](docs/api/queries/projectSummary.md) | query | How many of a project's tasks are in each status and what share that is, counted like the board and the backlog |
| [`projects`](docs/api/queries/projects.md) | query | The projects of the logged-in user, with their boards and members |
| [`createProject`](docs/api/mutations/createProject.md) | mutation | Creates a project with a default board; the logged-in user becomes its owner |
| [`createBoard`](docs/api/mutations/createBoard.md) | mutation | Adds a board with the default columns to a project; owner only |
| [`createSprint`](docs/api/mutations/createSprint.md) | mutation | Adds a planned sprint with a name and a number of days (1 to 30) to a board; owner only |
| [`startSprint`](docs/api/mutations/startSprint.md) | mutation | Starts a planned sprint from today for its days; one active sprint per board; owner only |
| [`closeSprint`](docs/api/mutations/closeSprint.md) | mutation | Closes the active sprint and saves its finished and unfinished tasks; unfinished ones go back to the backlog; owner only |
| [`deleteSprint`](docs/api/mutations/deleteSprint.md) | mutation | Deletes a planned or active sprint; all its tasks go back to the backlog; owner only |
| [`addTasksToSprint`](docs/api/mutations/addTasksToSprint.md) | mutation | Puts backlog tasks into a planned or active sprint (sprint planning); returns the sprint's tasks and story points total |
| [`removeTasksFromSprint`](docs/api/mutations/removeTasksFromSprint.md) | mutation | Takes tasks out of a planned or active sprint, back to the backlog |
| [`addProjectMember`](docs/api/mutations/addProjectMember.md) | mutation | Adds an existing account to a project by email, as a reader or writer |
| [`removeProjectMember`](docs/api/mutations/removeProjectMember.md) | mutation | Removes a reader or writer from a project; the owner can't be removed |
| [`board`](docs/api/queries/board.md) | query | One board with its columns |
| [`createTask`](docs/api/mutations/createTask.md) | mutation | Creates a task, or a subtask, in a column of a board |
| [`moveTask`](docs/api/mutations/moveTask.md) | mutation | Moves a task to another column, which changes its status |
| [`rankTask`](docs/api/mutations/rankTask.md) | mutation | Changes the place of a task in the project's backlog order |
| [`updateTask`](docs/api/mutations/updateTask.md) | mutation | Changes a task's title, description, priority, dates and story points |
| [`addTaskDependency`](docs/api/mutations/addTaskDependency.md) | mutation | Says that one task blocks another in the same project, refusing cycles |
| [`assignTask`](docs/api/mutations/assignTask.md) | mutation | Adds a project member to a task's assignees; a task can have several |
| [`unassignTask`](docs/api/mutations/unassignTask.md) | mutation | Removes one assignee from a task; the others stay |
| [`deleteSubtask`](docs/api/mutations/deleteSubtask.md) | mutation | Deletes one subtask after the user confirms; never its parent or anything else |
| [`taskComments`](docs/api/queries/taskComments.md) | query | The discussion of a task: its comments, oldest first, in pages, each with its author and time |
| [`addTaskComment`](docs/api/mutations/addTaskComment.md) | mutation | Posts a comment on a task; the server saves the author and the time |
| [`register`](docs/api/mutations/register.md) | mutation | Creates a user account from an email and a password |
| [`login`](docs/api/mutations/login.md) | mutation | Checks an email and password and returns an access token |
| [`logout`](docs/api/mutations/logout.md) | mutation | Ends the current session, so its token stops working |
| [`me`](docs/api/queries/me.md) | query | The user the access token belongs to |

Everything except `register` and `login` needs the token from `login`; see [Authentication](docs/api/README.md#authentication).

The types are described in [docs/api/types.md](docs/api/types.md), and how errors work in [docs/api/README.md](docs/api/README.md#errors).
