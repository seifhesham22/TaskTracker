using TaskTracker.API.Features.Tasks.GetTasks;

namespace TaskTracker.API.Features.Projects.Nodes
{
    [GraphQLName("ForecastDelay")]
    public sealed record ForecastDelayNode(
        TaskNode Task,
        TaskNode BlockedBy,
        DateTime ProjectedStartDate,
        DateTime ProjectedDueDate);
}
