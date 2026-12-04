using TaskTracker.API.Features.Tasks.GetTasks;

namespace TaskTracker.API.Features.Sprints.DeleteSprint
{
    public sealed record DeleteSprintPayload(Guid DeletedSprintId, IReadOnlyList<TaskNode> TasksMovedToBacklog);
}
