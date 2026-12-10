namespace TaskTracker.API.Domain.Forecasting
{
    public sealed record ForecastDependency(Guid BlockingTaskId, Guid BlockedTaskId);
}
