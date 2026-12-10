using TaskTracker.API.Domain.Enums;
using TaskTracker.API.Features.Tasks.GetTasks;

namespace TaskTracker.API.Features.Projects.Nodes
{
    [GraphQLName("ProjectForecast")]
    public sealed record ProjectForecastNode(
        ForecastStatus Status,
        DateTime? PlannedFinishDate,
        TaskNode? FinishTask,
        int RemainingTaskCount,
        ForecastIncompleteReason? IncompleteReason,
        IReadOnlyList<ForecastWarning> Warnings,
        IReadOnlyList<TaskNode> MissingDueDateTasks,
        IReadOnlyList<TaskNode> OverdueTasks,
        IReadOnlyList<ForecastDependencyConflictNode> DependencyConflicts)
    {
        public int MissingDueDateCount => MissingDueDateTasks.Count;
        public int OverdueCount => OverdueTasks.Count;
    }
}
