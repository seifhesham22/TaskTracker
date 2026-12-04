namespace TaskTracker.API.Features.Sprints.CreateSprint
{
    public record CreateSprintInput(Guid ProjectId, string Name, DateTimeOffset StartDate, DateTimeOffset EndDate);
}
