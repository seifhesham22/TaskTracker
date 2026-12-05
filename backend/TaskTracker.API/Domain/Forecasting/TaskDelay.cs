namespace TaskTracker.API.Domain.Forecasting
{
    public sealed record TaskDelay(Guid TaskId, Guid BlockedById, DateTime ProjectedStartDate, DateTime ProjectedDueDate);
}
