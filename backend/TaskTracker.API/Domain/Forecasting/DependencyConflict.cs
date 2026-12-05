namespace TaskTracker.API.Domain.Forecasting
{
    public sealed record DependencyConflict(Guid BlockingTaskId, Guid BlockedTaskId, int OverlapDays);
}
