namespace TaskTracker.API.Shared.Sprints
{
    public interface ISprintTaskLookupService
    {
        Task<SprintTasks> GetAsync(Guid sprintId, IReadOnlyCollection<Guid> taskIds, Guid userId, CancellationToken ct);
    }
}
