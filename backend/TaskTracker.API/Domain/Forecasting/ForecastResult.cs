using TaskTracker.API.Domain.Enums;

namespace TaskTracker.API.Domain.Forecasting
{
    public sealed record ForecastResult(
        ForecastStatus Status,
        DateTime? PlannedFinishDate,
        Guid? FinishTaskId,
        int RemainingTaskCount,
        ForecastIncompleteReason? IncompleteReason,
        IReadOnlyList<ForecastWarning> Warnings,
        IReadOnlyList<Guid> MissingDueDateTaskIds,
        IReadOnlyList<Guid> OverdueTaskIds,
        IReadOnlyList<DependencyConflict> DependencyConflicts);
}
