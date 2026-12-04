# workload

The workload view of a project: every member with the number of **open tasks** assigned to them and which tasks those are, so the owner can compare members and see who has much more work than the others. Members with more open tasks than the project's **workload threshold** are flagged with `isOverloaded`.

It uses the assignments and statuses as they are right now: assigning, unassigning, moving a task or removing a member changes the next answer at once. The only thing stored for it is the threshold, which the owner changes with [`setWorkloadThreshold`](../mutations/setWorkloadThreshold.md).

**Needs a token**: send `Authorization: Bearer <accessToken>` (see [Authentication](../README.md#authentication)).

**Owner only**: the user in the token must be the `OWNER` of the project. A `WRITER` or `READER` gets `AUTH_NOT_AUTHORIZED`. For anyone who isn't a member, the project doesn't seem to exist (`NOT_FOUND`). See [Project access](../README.md#project-access).

[Back to the API index](../README.md)

## What counts

| Rule | Meaning |
| ---- | ------- |
| Open task | A task in a column of category `BACKLOG`, `TO_DO` or `IN_PROGRESS`. Tasks in `DONE` or `CANCELLED` columns never count |
| Several assignees | A task assigned to two members counts once for each of them, so the counts can add up to more than the number of tasks |
| Members | Every current member is listed, also with 0 open tasks. Someone who left the project is not listed |
| Unassigned | Open tasks with no assignee who is still a member are in `unassigned`, for example the tasks of someone who left |
| Not counted | Deleted tasks, tasks on deleted boards, and tasks of other projects |
| Overloaded | `isOverloaded` is `true` when `openTaskCount` is **strictly above** `workloadThreshold`, and `false` at the threshold or below it. With the threshold at 5: 5 open tasks is not flagged, 6 is |
| Threshold | One number per project, from 1 to 100, saved on the project. Every project starts with 5. Only the owner changes it, with [`setWorkloadThreshold`](../mutations/setWorkloadThreshold.md) |

## Arguments

| Argument    | Type    | Required | Notes |
| ----------- | ------- | -------- | ----- |
| `projectId` | `UUID!` | yes      | |

## Returns

A [`ProjectWorkload`](../types.md#projectworkload):

- `members`: one [`MemberWorkload`](../types.md#memberworkload) per member, the most open tasks first (then by user name).
- `unassigned`: the open tasks nobody in the project is assigned to.
- `averageOpenTasks`: the average number of open tasks per member, rounded to 2 decimals.
- `workloadThreshold`: the project's threshold. Each member's `isOverloaded` is worked out from it.

**Finding members with too much work:** show a warning for each member with `isOverloaded: true`. The warning goes away by itself in the next answer once their open tasks drop to the threshold (a task is done, cancelled or given to someone else), or once the owner raises the threshold. The apps don't need to compare numbers themselves.

## Example

```graphql
query {
  workload(projectId: "01a1fe30-8db3-7290-ae70-2491f1b53207") {
    averageOpenTasks
    workloadThreshold
    members {
      userName
      role
      openTaskCount
      isOverloaded
      openTasks { readableId title status }
    }
    unassigned { readableId title }
  }
}
```

## Response

```json
{
  "data": {
    "workload": {
      "averageOpenTasks": 1.33,
      "workloadThreshold": 2,
      "members": [
        {
          "userName": "user1@local.test",
          "role": "WRITER",
          "openTaskCount": 3,
          "isOverloaded": true,
          "openTasks": [
            { "readableId": "TES-2", "title": "Build login page", "status": "IN_PROGRESS" },
            { "readableId": "TES-3", "title": "Set up CI pipeline", "status": "TO_DO" },
            { "readableId": "TES-7", "title": "Email notifications", "status": "BACKLOG" }
          ]
        },
        {
          "userName": "admin@local.test",
          "role": "OWNER",
          "openTaskCount": 1,
          "isOverloaded": false,
          "openTasks": [{ "readableId": "TES-4", "title": "Write API docs", "status": "TO_DO" }]
        },
        { "userName": "user2@local.test", "role": "READER", "openTaskCount": 0, "isOverloaded": false, "openTasks": [] }
      ],
      "unassigned": [{ "readableId": "TES-5", "title": "Add dark mode" }]
    }
  }
}
```

## Errors

| Case | `extensions.code` | Message |
| ---- | ----------------- | ------- |
| The project doesn't exist, or the user isn't a member of it | `NOT_FOUND` | Project '…' was not found. |
| The user is a `WRITER` or `READER` | `AUTH_NOT_AUTHORIZED` | Only the owner of the project can see the workload. |
| No token, or an expired or invalid token | `AUTH_NOT_AUTHENTICATED` | The current user is not authorized to access this resource. |

## Notes

- Each task in `openTasks` and `unassigned` is a full [`Task`](../types.md#task), in [backlog](backlog.md) order, so the screen can show and link it.
- Assignments are changed with [`assignTask`](../mutations/assignTask.md) and [`unassignTask`](../mutations/unassignTask.md), statuses with [`moveTask`](../mutations/moveTask.md), and the threshold with [`setWorkloadThreshold`](../mutations/setWorkloadThreshold.md).
