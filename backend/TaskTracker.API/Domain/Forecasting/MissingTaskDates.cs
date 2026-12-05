using TaskTracker.API.Domain.Enums;

namespace TaskTracker.API.Domain.Forecasting
{
    public sealed record MissingTaskDates(Guid TaskId, IReadOnlyList<TaskDateField> Missing);
}
