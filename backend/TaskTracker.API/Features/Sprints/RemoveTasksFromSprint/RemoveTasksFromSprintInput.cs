namespace TaskTracker.API.Features.Sprints.RemoveTasksFromSprint
{
    public record RemoveTasksFromSprintInput(Guid SprintId, IReadOnlyList<Guid> TaskIds);
}
