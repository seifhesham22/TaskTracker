# archiveProject

Archives a project: it leaves active work, but **nothing is deleted**. Its boards, columns, tasks, subtasks, sprints, comments, history, dependencies, assignees and members all stay exactly as they are. [`restoreProject`](restoreProject.md) makes it active again, as it was.

While the project is archived:

- **It leaves the active lists.** [`projects`](../queries/projects.md) no longer lists it; `projects(archived: true)` does, for every member. Its tasks leave [`tasks`](../queries/tasks.md) without a `boardId`.
- **Members can still read everything**, with the same roles as before: the board, the backlog, the tasks, the sprints, the comments, the history.
- **Nobody can change it.** Every change answers `PROJECT_ARCHIVED`, even for the owner. The only exceptions are [`restoreProject`](restoreProject.md) and [`removeProjectMember`](removeProjectMember.md).

The full list is in [Archived projects](../README.md#archived-projects).

The response is the [`Project`](../types.md#project) with `isArchived: true` and the time it was archived in `archivedAt`.

**Needs a token**: send `Authorization: Bearer <accessToken>` (see [Authentication](../README.md#authentication)).

**Owner only**: the user in the token must be the `OWNER` of the project. A `WRITER` or `READER` gets `AUTH_NOT_AUTHORIZED`. For anyone who isn't a member, the project doesn't seem to exist (`NOT_FOUND`). See [Project access](../README.md#project-access).

The frontend can show the "Archive" button only when the project's `role` is `OWNER` and `isArchived` is `false` (from [`projects`](../queries/projects.md)). The API refuses everyone else anyway.

[Back to the API index](../README.md)

## Rules

- **Archiving an archived project** is fine: nothing changes, and `archivedAt` keeps the time of the first archive.
- **All or nothing.** The project is archived, or nothing changes. A save that fails leaves it active.
- **Changes sent at the same moment.** A change that reaches the server while the project is being archived is either saved before the archive, or refused with `PROJECT_ARCHIVED`. Nothing is ever saved into an archived project.
- **Sprints stay as they are.** An active sprint stays active, and no task moves back to the backlog. After a restore, the owner can close it as usual.
- **Notifications.** Archiving sends none. The members' existing notifications keep showing their task, because members can still open it.

## Input

| Field       | Type    | Required | Notes |
| ----------- | ------- | -------- | ----- |
| `projectId` | `UUID!` | yes      | |

## Returns

The archived [`Project`](../types.md#project).

## Example

```graphql
mutation {
  archiveProject(input: { projectId: "01a1fe30-8db3-7290-ae70-2491f1b53207" }) {
    id
    name
    role
    isArchived
    archivedAt
  }
}
```

## Response

```json
{
  "data": {
    "archiveProject": {
      "id": "01a1fe30-8db3-7290-ae70-2491f1b53207",
      "name": "Test Project",
      "role": "OWNER",
      "isArchived": true,
      "archivedAt": "2026-12-05T11:42:17.204Z"
    }
  }
}
```

## Errors

| Case | `extensions.code` | Message |
| ---- | ----------------- | ------- |
| The project doesn't exist or was deleted, or the user isn't a member of it | `NOT_FOUND` | Project '…' was not found. |
| The user is a `WRITER` or `READER` | `AUTH_NOT_AUTHORIZED` | Only the owner of the project can archive it. |
| `projectId` is missing | (none) | Refused by the schema: the field is required |
| No token, or an expired or invalid token | `AUTH_NOT_AUTHENTICATED` | The current user is not authorized to access this resource. |

## Notes

- Archiving doesn't delete anything, but the nightly cleanup of [task history](../queries/taskHistory.md) still applies: entries older than 90 days are removed in every project, archived or not.
- There is no way to delete a project through the API.
