using TaskTracker.API.Domain.Enums;

namespace TaskTracker.API.Domain.Forecasting
{
    public sealed record ForecastTask(Guid Id, ColumnCategory Status, DateTime? StartDate, DateTime? DueDate);
}
