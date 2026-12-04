using TaskTracker.API.Domain.Entities;

namespace TaskTracker.API.Shared.Sprints
{
    public sealed record SprintTasks(Sprint Sprint, IReadOnlyList<TaskItem> Tasks);
}
