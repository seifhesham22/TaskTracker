namespace TaskTracker.API.Features.Sprints.AddTasksToSprint
{
    public record AddTasksToSprintInput(Guid SprintId, IReadOnlyList<Guid> TaskIds);
}
