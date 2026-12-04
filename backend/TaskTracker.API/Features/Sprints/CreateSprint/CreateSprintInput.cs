namespace TaskTracker.API.Features.Sprints.CreateSprint
{
    public record CreateSprintInput(Guid BoardId, string Name, int DurationDays);
}
