using TaskTracker.API.Domain.Enums;

namespace TaskTracker.API.Domain.Forecasting
{
    public sealed record ForecastResult(
        ForecastStatus Status,
        DateTime? FinishDate,
        Guid? FinishTaskId,
        int OpenTaskCount,
        IReadOnlyList<MissingTaskDates> MissingDates,
        IReadOnlyList<Guid> OverdueTaskIds,
        IReadOnlyList<TaskDelay> Delays);
}
