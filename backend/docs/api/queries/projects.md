# projects

Returns the projects of the logged-in user (the user in the token), sorted by name, each with the role the user has in it. By default only the active projects come back; with `archived: true`, only the archived ones (see [Archived projects](#archived-projects)). Deleted projects never come back. A user who is in no project gets an empty list.

This is what the sidebar asks for: every project with its boards and sprints, in one request.

**Needs a token**: send `Authorization: Bearer <accessToken>` (see [Authentication](../README.md#authentication)).

[Back to the API index](../README.md)

## Arguments

| Argument | Type    | Required | Notes |
| -------- | ------- | -------- | ----- |
| `userId` | `UUID`  | no       | Leave it out. Kept so older clients keep working: if it is sent, it must be the logged-in user's own id |
| `archived` | `Boolean!` | no, default `false` | `false`: the active projects. `true`: the archived projects |

## Returns

A list of [`Project`](../types.md#project).

## Example

```graphql
query {
  projects {
    id
    key
    name
    role
    isArchived
    archivedAt
    boards {
      id
      name
    }
    sprints {
      id
      name
      durationDays
      startDate
      endDate
      status
      totalStoryPoints
    }
    projectMembers {
      userName
      role
    }
  }
}
```

## Response

```json
{
  "data": {
    "projects": [
      {
        "id": "01a18766-48a1-7b2e-9c3f-5d6e7f809a1b",
        "key": "TES",
        "name": "Test Project",
        "role": "OWNER",
        "isArchived": false,
        "archivedAt": null,
        "boards": [{ "id": "01a18766-48b5-7fb8-a04c-13e1bf648def", "name": "Test Board" }],
        "sprints": [
          {
            "id": "01a24a10-6c2e-7d41-9b8f-3e5a7c9d1f20",
            "name": "Sprint 3",
            "durationDays": 14,
            "startDate": "2026-12-07T00:00:00Z",
            "endDate": "2026-12-20T00:00:00Z",
            "status": "ACTIVE",
            "totalStoryPoints": 8
          }
        ],
        "projectMembers": [
          { "userName": "admin@local.test", "role": "OWNER" },
          { "userName": "user1@local.test", "role": "OWNER" },
          { "userName": "user2@local.test", "role": "OWNER" },
          { "userName": "user3@local.test", "role": "OWNER" },
          { "userName": "user4@local.test", "role": "OWNER" }
        ]
      }
    ]
  }
}
```

## Which projects are listed

- Only the projects the user is a member of, with any role. Other projects never come back, not even their names.
- Membership is checked on every request; the token holds no projects or roles. A member removed with [`removeProjectMember`](../mutations/removeProjectMember.md) no longer gets the project from their next request, and all its data answers `NOT_FOUND` (see [Opening a project](#opening-a-project)). They don't need to log in again, and the same token keeps working for their other projects.
- A removed member who is added back with [`addProjectMember`](../mutations/addProjectMember.md) gets the project again, with the new role, with the same token.
- A deleted project is not listed for anyone, and all its data answers `NOT_FOUND`.
- An archived project is listed only with `archived: true`, for every member, until the owner restores it.

## Archived projects

The owner archives a project with [`archiveProject`](../mutations/archiveProject.md) and brings it back with [`restoreProject`](../mutations/restoreProject.md). Nothing is deleted: the project only leaves active work.

```graphql
query {
  projects(archived: true) {
    id
    name
    role
    isArchived
    archivedAt
  }
}
```

```json
{
  "data": {
    "projects": [
      {
        "id": "01a1fe30-8db3-7290-ae70-2491f1b53207",
        "name": "Test Project",
        "role": "WRITER",
        "isArchived": true,
        "archivedAt": "2026-12-05T11:42:17.204Z"
      }
    ]
  }
}
```

- An archived project opens like an active one (see [Opening a project](#opening-a-project)): every member can still read its boards, tasks, backlog, sprints, comments and history, with the same role.
- Nobody can change it, the owner too: every change answers `PROJECT_ARCHIVED` until the owner restores it. The client can hide the buttons that change things when `isArchived` is `true`. The only changes that still work are [`restoreProject`](../mutations/restoreProject.md) and [`removeProjectMember`](../mutations/removeProjectMember.md).
- All the rules are in [Archived projects](../README.md#archived-projects).

## Opening a project

The project's `id` and the `id`s of its `boards` are what the project's pages send:

| Page | Request | Who can |
| ---- | ------- | ------- |
| Backlog | [`backlog(projectId)`](backlog.md) | Any member |
| A board | [`board(id)`](board.md) and [`tasks(boardId)`](tasks.md), with a board `id` from `boards` | Any member |
| Members | `projectMembers` from this query | Any member |
| Sprints | `sprints` of each board in `boards` (or all the project's sprints in `sprints`, each with its `boardId`): `tasks` and `totalStoryPoints` for the plan, `finishedTasks` and `unfinishedTasks` for a closed sprint | Any member |
| Workload | [`workload(projectId)`](workload.md), and [`setWorkloadThreshold`](../mutations/setWorkloadThreshold.md) to change when members are flagged as overloaded | The `OWNER` |
| Summary | [`projectSummary(projectId)`](projectSummary.md) | Any member |
| New board | [`createBoard`](../mutations/createBoard.md) | The `OWNER` |
| New sprint, start, close or delete a sprint | [`createSprint`](../mutations/createSprint.md), [`startSprint`](../mutations/startSprint.md), [`closeSprint`](../mutations/closeSprint.md), [`deleteSprint`](../mutations/deleteSprint.md) | The `OWNER` |
| Plan a sprint | [`addTasksToSprint`](../mutations/addTasksToSprint.md), [`removeTasksFromSprint`](../mutations/removeTasksFromSprint.md) | A `WRITER` or the `OWNER` |
| A task's discussion | [`taskComments(taskId)`](taskComments.md) to read, [`addTaskComment`](../mutations/addTaskComment.md) to post | Any member reads; a `WRITER` or the `OWNER` posts |
| Archive or restore the project | [`archiveProject`](../mutations/archiveProject.md), [`restoreProject`](../mutations/restoreProject.md) | The `OWNER` |

`key` is for showing: it starts every task's `readableId`, for example `TES-12`. Requests always take the `id`.

A page opened with the id of a project the user isn't a member of (or no longer is), or of a deleted project, gets `NOT_FOUND`, the same as for an id that doesn't exist. The client can then go back to the projects list:

```json
{
  "errors": [
    {
      "message": "Project '01a182a9-9195-783d-baa3-8ffde80a5072' was not found.",
      "path": ["backlog"],
      "extensions": { "code": "NOT_FOUND" }
    }
  ],
  "data": null
}
```

A board id of such a project gets `Board '…' was not found.` in the same way.

## Errors

| Case                | `extensions.code` | Message |
| ------------------- | ----------------- | ------- |
| `userId` is someone else's id | `AUTH_NOT_AUTHORIZED` | You can only list your own projects. |
| No token, or an expired or invalid token | `AUTH_NOT_AUTHENTICATED` | The current user is not authorized to access this resource. |

A value of `archived` that isn't `true` or `false` is refused by the schema before the request runs.

## Notes

- `boards`, `sprints` and `projectMembers` are loaded with DataLoaders: one SQL query each for all the projects in the response, and only when the query asks for them.
- Boards also have `columns` (see [`Board`](../types.md#board)), but the sidebar doesn't need them.
