using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Features.Tasks.GetTasks;

namespace TaskTracker.API.Features.Projects.Nodes
{
    [GraphQLName("ProjectForecast")]
    public sealed record ProjectForecastNode(
        ForecastStatus Status,
        DateTime? FinishDate,
        TaskNode? FinishTask,
        int OpenTaskCount,
        IReadOnlyList<ForecastMissingDatesNode> MissingDates,
        IReadOnlyList<TaskNode> OverdueTasks,
        IReadOnlyList<ForecastDelayNode> DelayedTasks);
}
