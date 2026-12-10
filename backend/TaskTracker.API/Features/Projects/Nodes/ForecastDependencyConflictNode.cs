using TaskTracker.API.Features.Tasks.GetTasks;

namespace TaskTracker.API.Features.Projects.Nodes
{
    [GraphQLName("ForecastDependencyConflict")]
    public sealed record ForecastDependencyConflictNode(TaskNode BlockingTask, TaskNode BlockedTask, int OverlapDays);
}
