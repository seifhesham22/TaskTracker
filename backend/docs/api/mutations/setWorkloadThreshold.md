# setWorkloadThreshold

Changes a project's **workload threshold**: the number of open tasks a member can have before the [workload](../queries/workload.md) flags them as overloaded. A member is flagged (`isOverloaded: true`) only when their `openTaskCount` is **strictly above** the threshold. At the threshold or below it, they are not flagged.

The threshold is saved on the project, so it stays the same for every later request and for every device, until the owner changes it again. Every project starts with **5**, also the projects that existed before the threshold was added.

The response is the project's [`ProjectWorkload`](../types.md#projectworkload), already counted with the new threshold, so the screen can show the new warnings without asking again.

**Needs a token**: send `Authorization: Bearer <accessToken>` (see [Authentication](../README.md#authentication)).

**Owner only**: the user in the token must be the `OWNER` of the project. A `WRITER` or `READER` gets `AUTH_NOT_AUTHORIZED`. For anyone who isn't a member, the project doesn't seem to exist (`NOT_FOUND`). See [Project access](../README.md#project-access).

[Back to the API index](../README.md)

## Rules

- **The threshold** is a whole number of open tasks from **1 to 100**. `0`, negative numbers and anything over 100 are refused.
- **One threshold per project.** It applies to every member of that project and doesn't change other projects.
- **Strictly above.** With a threshold of 5: 5 open tasks is not flagged, 6 is.
- **Only open tasks count**, as everywhere in the workload: tasks in `BACKLOG`, `TO_DO` or `IN_PROGRESS` columns. Done and cancelled tasks never count. See [What counts](../queries/workload.md#what-counts).
- **Sending the value that is already saved** is fine: nothing changes, and the workload comes back as usual.
- **A refused request saves nothing**, and a save that fails keeps the old threshold.
- If two changes arrive at the same moment, both succeed and the one saved last is kept.

## Input

| Field       | Type    | Required | Notes |
| ----------- | ------- | -------- | ----- |
| `projectId` | `UUID!` | yes      | |
| `threshold` | `Int!`  | yes      | 1 to 100 open tasks |

## Returns

The [`ProjectWorkload`](../types.md#projectworkload) of the project, with `workloadThreshold` set to the new value and `isOverloaded` worked out again for every member.

## Example

```graphql
mutation {
  setWorkloadThreshold(input: { projectId: "01a1fe30-8db3-7290-ae70-2491f1b53207", threshold: 2 }) {
    workloadThreshold
    members { userName openTaskCount isOverloaded }
  }
}
```

## Response

```json
{
  "data": {
    "setWorkloadThreshold": {
      "workloadThreshold": 2,
      "members": [
        { "userName": "user1@local.test", "openTaskCount": 3, "isOverloaded": true },
        { "userName": "admin@local.test", "openTaskCount": 2, "isOverloaded": false },
        { "userName": "user2@local.test", "openTaskCount": 0, "isOverloaded": false }
      ]
    }
  }
}
```

## Errors

| Case | `extensions.code` | Message |
| ---- | ----------------- | ------- |
| The threshold is below 1 or above 100 | `BAD_USER_INPUT` | Workload threshold must be between 1 and 100 open tasks. |
| The project doesn't exist or was deleted, or the user isn't a member of it | `NOT_FOUND` | Project '…' was not found. |
| The user is a `WRITER` or `READER` | `AUTH_NOT_AUTHORIZED` | Only the owner of the project can change the workload threshold. |
| The project is archived (see [Archived projects](../README.md#archived-projects)) | `PROJECT_ARCHIVED` | Project '…' is archived, so it can't change. The owner can restore it to make changes again. |
| No token, or an expired or invalid token | `AUTH_NOT_AUTHENTICATED` | The current user is not authorized to access this resource. |

A missing `projectId` or `threshold`, or a value that isn't a whole number, is refused by the schema before the request runs.
