# restoreProject

Makes an archived project active again, exactly as it was before [`archiveProject`](archiveProject.md): the same boards, tasks, sprints, comments, history and members, each member with the same role.

After the restore:

- The project is back in [`projects`](../queries/projects.md) for every member, and gone from `projects(archived: true)`.
- Its tasks are back in [`tasks`](../queries/tasks.md) without a `boardId`.
- Members can change it again, as their role allows.

The response is the [`Project`](../types.md#project) with `isArchived: false` and `archivedAt: null`.

**Needs a token**: send `Authorization: Bearer <accessToken>` (see [Authentication](../README.md#authentication)).

**Owner only**: the user in the token must be the `OWNER` of the project. A `WRITER` or `READER` gets `AUTH_NOT_AUTHORIZED`. For anyone who isn't a member, the project doesn't seem to exist (`NOT_FOUND`). See [Project access](../README.md#project-access).

The frontend can show the "Restore" button only when the project's `role` is `OWNER` and `isArchived` is `true` (from `projects(archived: true)`). The API refuses everyone else anyway.

[Back to the API index](../README.md)

## Rules

- **Restoring a project that isn't archived** is fine: nothing changes, and the project comes back as it is.
- **All or nothing.** The project is restored, or nothing changes. A save that fails leaves it archived.
- **Only members who are still in the project** get it back. Someone removed while it was archived doesn't.
- A restored project can be archived again later. `archivedAt` is then the time of the new archive.

## Input

| Field       | Type    | Required | Notes |
| ----------- | ------- | -------- | ----- |
| `projectId` | `UUID!` | yes      | |

## Returns

The restored [`Project`](../types.md#project).

## Example

```graphql
mutation {
  restoreProject(input: { projectId: "01a1fe30-8db3-7290-ae70-2491f1b53207" }) {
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
    "restoreProject": {
      "id": "01a1fe30-8db3-7290-ae70-2491f1b53207",
      "name": "Test Project",
      "role": "OWNER",
      "isArchived": false,
      "archivedAt": null
    }
  }
}
```

## Errors

| Case | `extensions.code` | Message |
| ---- | ----------------- | ------- |
| The project doesn't exist or was deleted, or the user isn't a member of it | `NOT_FOUND` | Project '…' was not found. |
| The user is a `WRITER` or `READER` | `AUTH_NOT_AUTHORIZED` | Only the owner of the project can restore it. |
| `projectId` is missing | (none) | Refused by the schema: the field is required |
| No token, or an expired or invalid token | `AUTH_NOT_AUTHENTICATED` | The current user is not authorized to access this resource. |
